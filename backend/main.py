# backend/main.py
from fastapi import FastAPI, UploadFile, File, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field
from typing import List, Optional
from agent import agent, Message
import os
from pathlib import Path
from ingest import ingest_file

DATA_DIR = Path(__file__).resolve().parent / "data"
QDRANT_COLLECTIONS_DIR = Path(__file__).resolve().parent / "qdrant_db" / "collection"
DATA_DIR.mkdir(exist_ok=True)
QDRANT_COLLECTIONS_DIR.mkdir(parents=True, exist_ok=True)

app = FastAPI()

origins = ["http://localhost:5173"]
app.add_middleware(
    CORSMiddleware,
    allow_origins=origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

class QueryRequest(BaseModel):
    question: str
    chat_history: Optional[List[Message]] = Field(default_factory=list)
    summary: Optional[str] = ""

class QueryResponse(BaseModel):
    answer: str
    chat_history: List[Message]
    summary: str


@app.post("/upload")
async def upload_files(files: List[UploadFile] = File(...)):
    """Accept multiple PDF/DOCX files, save to backend/data and ingest each into its own qdrant collection.
    Returns a list of created collection names.
    """
    created = []
    for upload in files:
        filename = upload.filename
        if not filename:
            continue
        # sanitize name and create local path
        safe_name = Path(filename).stem.replace(' ', '_')
        dest_path = DATA_DIR / filename
        try:
            with open(dest_path, "wb") as f:
                content = await upload.read()
                f.write(content)
        except Exception as e:
            raise HTTPException(status_code=500, detail=f"Failed to save {filename}: {e}")

        # call ingest helper to create collection named after file stem
        try:
            collection_name = safe_name.lower()
            ingest_file(str(dest_path), collection_name)
            created.append(collection_name)
        except Exception as e:
            # continue ingesting remaining files but report error
            print(f"Error ingesting {filename}: {e}")

    return {"created_collections": created}


@app.get("/collections")
def list_collections():
    """Return list of qdrant collection directories available under qdrant_db/collection or qdrant_db root depending on storage layout."""
    cols = []
    # Check qdrant_db/collection/<name>
    coll_dir = QDRANT_COLLECTIONS_DIR
    if coll_dir.exists():
        for child in coll_dir.iterdir():
            if child.is_dir():
                cols.append(child.name)

    # Also check qdrant_db root for collections (if using different layout)
    qdrant_root = Path(__file__).resolve().parent / "qdrant_db"
    if qdrant_root.exists():
        for child in qdrant_root.iterdir():
            if child.is_dir() and child.name != "collection":
                cols.append(child.name)

    # dedupe
    cols = sorted(list(set(cols)))
    return {"collections": cols}

@app.post("/query", response_model=QueryResponse)
def process_query(request: QueryRequest):
    initial_state = {
        "question": request.question,
        "chat_history": request.chat_history,
        "summary": request.summary,
    }
    
    result = agent.invoke(initial_state)
    
    # *** CHANGE 3: No need for a default message here anymore ***
    # The 'generation' key will now always be in the final result.
    answer = result.get("generation", "An unexpected error occurred.") 
    
    return QueryResponse(
        answer=answer,
        chat_history=result.get("chat_history", []),
        summary=result.get("summary", request.summary)
    )