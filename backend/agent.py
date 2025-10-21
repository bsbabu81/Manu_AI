# backend/agent.py
import os
from typing import List
from typing_extensions import TypedDict

from dotenv import load_dotenv
from langchain_google_genai import ChatGoogleGenerativeAI
from langchain_huggingface import HuggingFaceEmbeddings
from langchain_community.vectorstores import Qdrant
from langchain_core.prompts import ChatPromptTemplate
from langchain_core.output_parsers import StrOutputParser, JsonOutputParser
from langgraph.graph import StateGraph, END

class Message(TypedDict):
    role: str
    content: str

load_dotenv()

llm = ChatGoogleGenerativeAI(model="gemini-2.0-flash", temperature=0)
embeddings = HuggingFaceEmbeddings(model_name="all-MiniLM-L6-v2")
qdrant_client = Qdrant.from_existing_collection(
    path="qdrant_db/",
    collection_name="manuals",
    embedding=embeddings,
)
retriever = qdrant_client.as_retriever()

class GraphState(TypedDict):
    question: str
    documents: List[str]
    chat_history: List[Message]
    summary: str
    relevance_grade: str
    # *** CHANGE 1: Add 'generation' to the official state ***
    generation: str 
    # Add available_collections so downstream nodes can see which collections exist
    available_collections: List[str]

def retrieve(state):
    print("---RETRIEVING DOCUMENTS---")
    question = state["question"]
    # Look for collections under qdrant_db/collection and qdrant_db root
    from pathlib import Path
    qdrant_root = Path(__file__).resolve().parent / "qdrant_db"
    collections_dir = qdrant_root / "collection"
    all_docs = []
    collection_names = []

    def query_collection(path, collection_name):
        try:
            client = Qdrant.from_existing_collection(path=str(path), collection_name=collection_name, embedding=embeddings)
            retr = client.as_retriever()
            # Try common retrieval APIs
            if hasattr(retr, 'invoke'):
                return retr.invoke(question)
            if hasattr(retr, 'get_relevant_documents'):
                return retr.get_relevant_documents(question)
            if hasattr(retr, 'similarity_search'):
                return retr.similarity_search(question)
            return []
        except Exception as e:
            print(f"Error querying collection {collection_name} at {path}: {e}")
            return []

    # Query collections subfolder
    if collections_dir.exists():
        for child in collections_dir.iterdir():
            if child.is_dir():
                docs = query_collection(child, child.name)
                all_docs.extend(docs)
                collection_names.append(child.name)

    # Also query collections directly under qdrant_db/
    if qdrant_root.exists():
        for child in qdrant_root.iterdir():
            if child.is_dir() and child.name != 'collection':
                docs = query_collection(child, child.name)
                all_docs.extend(docs)
                collection_names.append(child.name)

    # Fallback: use default retriever if nothing found
    if not all_docs:
        try:
            if hasattr(retriever, 'invoke'):
                all_docs = retriever.invoke(question)
            elif hasattr(retriever, 'get_relevant_documents'):
                all_docs = retriever.get_relevant_documents(question)
            elif hasattr(retriever, 'similarity_search'):
                all_docs = retriever.similarity_search(question)
            else:
                all_docs = []
        except Exception as e:
            print(f"Fallback retrieval error: {e}")

    # dedupe collection names and include in returned state so downstream nodes can use them
    collection_names = sorted(list(set(collection_names)))
    return {"documents": all_docs, "question": question, "available_collections": collection_names}


def grade_documents(state):
    print("---GRADING DOCUMENT RELEVANCE---")
    question = state["question"]
    documents = state["documents"]
    
    if not documents:
        print("---DECISION: NO DOCUMENTS FOUND, ROUTE TO GENERAL---")
        return {"relevance_grade": "no"}

    prompt = ChatPromptTemplate.from_template(
        """Given the user's question and the retrieved document snippets, determine if the documents are directly relevant for answering the question.
        Respond with a single JSON object with a single key "grade" and a value of "yes" or "no".

        Question: {question}
        Documents: {documents}
        Available collections: {available_collections}
        (These are the named Qdrant collections on disk; prefer documents from these collections when relevant.)"""
    )
    
    grader_chain = prompt | llm | JsonOutputParser()
    docs_content = "\n\n".join([d.page_content for d in documents])
    try:
        result = grader_chain.invoke({"question": question, "documents": docs_content, "available_collections": ", ".join(state.get("available_collections", []))})
        grade = result.get("grade", "no")
        print(f"---DECISION: GRADED AS '{grade}'---")
        return {"relevance_grade": grade}
    except Exception as e:
        print(f"---ERROR IN GRADING: {e}---")
        return {"relevance_grade": "no"}

def generate_from_docs(state):
    print("---GENERATING ANSWER FROM DOCUMENTS---")
    question = state["question"]
    documents = state["documents"]
    chat_history = state["chat_history"]
    summary = state["summary"]

    prompt = ChatPromptTemplate.from_template(
        """You are an expert assistant for manufacturing maintenance. 
        Answer the user's question using the relevant context from the manuals as your primary source of truth.
        Also consider the current conversation summary and the recent chat history for context.

        CURRENT CONVERSATION SUMMARY: {summary}
        RECENT CHAT HISTORY: {chat_history}
        AVAILABLE COLLECTIONS: {available_collections}
        RELEVANT MANUAL CONTEXT: {context}
        USER'S QUESTION: {question}
        Note: You can reference the available collection names to explain where information came from."""
    )
    
    chain = prompt | llm | StrOutputParser()
    history_str = "\n".join([f"{msg['role']}: {msg['content']}" for msg in chat_history])
    generation = chain.invoke({
        "context": "\n---\n".join([doc.page_content for doc in documents]), 
        "question": question, "summary": summary, "chat_history": history_str,
        "available_collections": ", ".join(state.get("available_collections", []))
    })
    
    new_history = chat_history + [{"role": "user", "content": question}, {"role": "ai", "content": generation}]
    return {"generation": generation, "chat_history": new_history}

def generate_general(state):
    print("---GENERATING GENERAL RESPONSE---")
    question = state["question"]
    chat_history = state["chat_history"]
    summary = state["summary"]

    prompt = ChatPromptTemplate.from_template(
        """You are a helpful AI assistant. Answer the user's question. Use the conversation summary and chat history for context if needed.

        CURRENT CONVERSATION SUMMARY: {summary}
        RECENT CHAT HISTORY: {chat_history}
        AVAILABLE COLLECTIONS: {available_collections}
        USER'S QUESTION: {question}"""
    )
    
    chain = prompt | llm | StrOutputParser()
    history_str = "\n".join([f"{msg['role']}: {msg['content']}" for msg in chat_history])
    generation = chain.invoke({"question": question, "summary": summary, "chat_history": history_str, "available_collections": ", ".join(state.get("available_collections", []))})
    
    new_history = chat_history + [{"role": "user", "content": question}, {"role": "ai", "content": generation}]
    return {"generation": generation, "chat_history": new_history}

# *** CHANGE 2: Modify the summarize function ***
def summarize(state):
    print("---SUMMARIZING CONVERSATION---")
    chat_history = state["chat_history"]
    # Get the generation from the previous step
    generation = state["generation"] 

    prompt = ChatPromptTemplate.from_template(
        """Distill the following conversation into a concise summary. 
        Focus on the key topics, user intent, and critical information exchanged.

        CONVERSATION: {chat_history}
        CONCISE SUMMARY:"""
    )
    chain = prompt | llm | StrOutputParser()
    history_str = "\n".join([f"{msg['role']}: {msg['content']}" for msg in chat_history])
    summary = chain.invoke({"chat_history": history_str})
    
    # IMPORTANT: Pass the generation through while resetting history
    return {"summary": summary, "chat_history": [], "generation": generation}

def should_summarize(state):
    if len(state["chat_history"]) > 4:
        return "yes"
    return "no"

def route_after_grading(state):
    if state["relevance_grade"] == "yes":
        return "generate_from_docs"
    else:
        return "generate_general"

workflow = StateGraph(GraphState)

workflow.add_node("retrieve", retrieve)
workflow.add_node("grade_documents", grade_documents)
workflow.add_node("generate_from_docs", generate_from_docs)
workflow.add_node("generate_general", generate_general)
workflow.add_node("summarize", summarize)
workflow.set_entry_point("retrieve")
workflow.add_edge("retrieve", "grade_documents")
workflow.add_conditional_edges(
    "grade_documents", route_after_grading,
    {"generate_from_docs": "generate_from_docs", "generate_general": "generate_general"}
)
workflow.add_conditional_edges("generate_from_docs", should_summarize, {"yes": "summarize", "no": END})
workflow.add_conditional_edges("generate_general", should_summarize, {"yes": "summarize", "no": END})
workflow.add_edge("summarize", END)

agent = workflow.compile()
