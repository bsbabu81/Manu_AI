# backend/ingest.py
import os
from dotenv import load_dotenv
from langchain_community.document_loaders import PyPDFLoader, DirectoryLoader
from langchain.text_splitter import RecursiveCharacterTextSplitter
from langchain_huggingface import HuggingFaceEmbeddings
from langchain_community.vectorstores import Qdrant

load_dotenv()

# 1. Define models and defaults
EMBEDDING_MODEL = "all-MiniLM-L6-v2" # A good, fast, local model
QDRANT_ROOT = "qdrant_db"

def ingest_file(file_path: str, collection_name: str):
    """Ingest a single file (PDF or DOCX) into a Qdrant collection named `collection_name`.
    This will create the qdrant collection under qdrant_db/collection/<collection_name> or use the Qdrant API to create named collections.
    """
    from langchain_community.document_loaders import PyPDFLoader
    try:
        from langchain_community.document_loaders import UnstructuredWordDocumentLoader
        word_loader_available = True
    except Exception:
        word_loader_available = False

    # 0. Load document
    lower = file_path.lower()
    documents = []
    if lower.endswith('.pdf'):
        loader = PyPDFLoader(file_path)
        documents = loader.load()
    elif lower.endswith('.docx') or lower.endswith('.doc'):
        if word_loader_available:
            loader = UnstructuredWordDocumentLoader(file_path)
            documents = loader.load()
        else:
            raise RuntimeError("DOCX loader not available. Install required optional dependencies for docx support.")
    else:
        # As a fallback, read text
        with open(file_path, 'r', encoding='utf-8', errors='ignore') as f:
            text = f.read()
        from langchain.schema import Document
        documents = [Document(page_content=text)]

    if not documents:
        raise RuntimeError(f"No documents extracted from {file_path}")

    # 1. Split documents
    text_splitter = RecursiveCharacterTextSplitter(chunk_size=1000, chunk_overlap=100)
    texts = text_splitter.split_documents(documents)

    # 2. Initialize embedding model
    embeddings = HuggingFaceEmbeddings(model_name=EMBEDDING_MODEL)

    # 3. Create/populate qdrant collection
    # Use collection_name under qdrant_db/collection/<collection_name>
    qdrant_collection_path = f"{QDRANT_ROOT}/collection/{collection_name}"
    qdrant = Qdrant.from_documents(
        texts,
        embeddings,
        path=qdrant_collection_path,
        collection_name=collection_name,
    )
    return qdrant


def main():
    print("Starting data ingestion (batch)...")
    # 2. Load documents
    DATA_PATH = "data/" # Create a 'data' folder and put your PDFs there
    loader = DirectoryLoader(DATA_PATH, glob="*.pdf", loader_cls=PyPDFLoader)
    documents = loader.load()
    if not documents:
        print("No documents found. Please add your manuals to the 'data' folder.")
        return

    print(f"Loaded {len(documents)} documents.")

    # 3. Split documents into chunks
    text_splitter = RecursiveCharacterTextSplitter(chunk_size=1000, chunk_overlap=100)
    texts = text_splitter.split_documents(documents)
    print(f"Split into {len(texts)} chunks.")

    # 4. Initialize embedding model
    embeddings = HuggingFaceEmbeddings(model_name=EMBEDDING_MODEL)

    # 5. Create and populate Qdrant database
    print("Creating Qdrant vector store...")
    qdrant = Qdrant.from_documents(
        texts,
        embeddings,
        path=QDRANT_ROOT,
        collection_name="manuals",
    )
    print("Ingestion complete! Your Qdrant DB is ready.")


if __name__ == "__main__":
    main()