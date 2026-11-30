"""
Filezard conversion server (optional).

Provides high-fidelity PDF -> Word conversion with pdf2docx for users who
choose the "High fidelity" mode. Files are processed in a temporary
directory and deleted as soon as the response is sent; nothing is stored
or logged.

Run locally:
    pip install -r requirements.txt
    uvicorn app:app --port 8000

Environment:
    ALLOWED_ORIGINS   comma-separated list of origins allowed to call the API
                      (default: http://localhost:5173)
    MAX_UPLOAD_MB     maximum upload size in MB (default: 50)
"""

import os
import shutil
import tempfile

from fastapi import FastAPI, File, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from starlette.background import BackgroundTask

MAX_UPLOAD_MB = int(os.environ.get("MAX_UPLOAD_MB", "50"))
ALLOWED_ORIGINS = [
    o.strip()
    for o in os.environ.get("ALLOWED_ORIGINS", "http://localhost:5173").split(",")
    if o.strip()
]

app = FastAPI(title="Filezard conversion server", docs_url=None, redoc_url=None)
app.add_middleware(
    CORSMiddleware,
    allow_origins=ALLOWED_ORIGINS,
    allow_methods=["POST", "GET"],
    allow_headers=["*"],
)


@app.get("/health")
def health():
    return {"ok": True}


@app.post("/convert/pdf-to-docx")
async def pdf_to_docx(file: UploadFile = File(...)):
    workdir = tempfile.mkdtemp(prefix="filezard-")
    cleanup = BackgroundTask(shutil.rmtree, workdir, ignore_errors=True)
    try:
        src = os.path.join(workdir, "input.pdf")
        dst = os.path.join(workdir, "output.docx")

        size = 0
        with open(src, "wb") as out:
            while chunk := await file.read(1024 * 1024):
                size += len(chunk)
                if size > MAX_UPLOAD_MB * 1024 * 1024:
                    raise HTTPException(413, f"File is larger than {MAX_UPLOAD_MB} MB.")
                out.write(chunk)

        with open(src, "rb") as f:
            if f.read(5) != b"%PDF-":
                raise HTTPException(400, "This file is not a PDF.")

        from pdf2docx import Converter  # imported lazily: it is slow to load

        try:
            cv = Converter(src)
            try:
                cv.convert(dst, multi_processing=False)
            finally:
                cv.close()
        except Exception as exc:  # noqa: BLE001 - report conversion failures to the client
            msg = str(exc).lower()
            if "password" in msg or "encrypt" in msg:
                raise HTTPException(400, "This PDF is password-protected. Unlock it first.")
            raise HTTPException(500, "Conversion failed. The PDF may be damaged.")

        name = os.path.splitext(os.path.basename(file.filename or "document.pdf"))[0] + ".docx"
        return FileResponse(
            dst,
            media_type="application/vnd.openxmlformats-officedocument.wordprocessingml.document",
            filename=name,
            background=cleanup,
        )
    except HTTPException:
        shutil.rmtree(workdir, ignore_errors=True)
        raise
