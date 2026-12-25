"""Local SQL Server COPY_ONLY backup and isolated restore rehearsal. No retention deletes."""
import argparse
import datetime
import hashlib
import json
from pathlib import Path
import re
import subprocess
import uuid
import zipfile
from urllib.parse import unquote

ROOT = Path(__file__).resolve().parents[2]
STORE = ROOT / "backups"
UPLOADS = ROOT / "public/uploads"

def stamp():
    return datetime.datetime.now().strftime("%Y%m%d_%H%M%S_") + uuid.uuid4().hex[:10]

def target(name):
    if not re.fullmatch(r"LuminaV39_QA_[0-9]{8}_[0-9]{6}_[a-f0-9]{10}",name):
        raise ValueError("Refusing non-QA target")
    return name

def sql(server,statement):
    return subprocess.run(["sqlcmd","-S",server,"-E","-C","-b","-l","8","-t","300","-h","-1","-W",
        "-Q","SET NOCOUNT ON; "+statement],check=True)

def digest(f):
    return hashlib.file_digest(f,"sha256").hexdigest()

def references(server,db,images):
    if db!="LuminaNovel": target(db)
    fields={"User":["avatar"],"Story":["coverImage"],"ChapterImage":["url"],
        "MangaPageResult":["originalUrl","inpaintedUrl","finalUrl"],
        "StudioProject":["coverUrl"],"StudioComicChapter":["thumbnailUrl"],
        "StudioCharacter":["avatarUrl","variantsJson"],"StudioComicPage":["composedImageUrl","panelsJson"]}
    query=" UNION ALL ".join(f"SELECT CAST([{col}] AS nvarchar(max)) FROM [{table}] WHERE [{col}] LIKE '%/uploads/%'"
                             for table,cols in fields.items() for col in cols)
    result=subprocess.run(["sqlcmd","-S",server,"-d",db,"-E","-C","-b","-l","8","-t","60",
        "-f","65001","-y","0","-w","65535","-Q","SET NOCOUNT ON; "+query],
        capture_output=True,check=True,encoding="utf-8")
    files=sorted(unquote(name) for name in re.findall(r"""/uploads/([^"'\s\\?#<>]+)""",result.stdout)
                 if not name.startswith("cache/"))
    missing=set(files)-images.keys()
    if missing: raise ValueError(f"Missing {len(missing)} referenced uploads, first: {sorted(missing)[0][:120]}")
    print("References",len(files),len(set(files)),"distinct")
    return hashlib.sha256(json.dumps(files).encode()).hexdigest()

def inventory(folder):
    result={}
    for path in sorted(folder.rglob("*")):
        name=path.relative_to(folder)
        if not path.is_file() or "cache" in name.parts: continue
        if not path.resolve().is_relative_to(folder.resolve()): raise ValueError("Unexpected external file")
        with path.open("rb") as f: result[name.as_posix()]=digest(f)
    if not result: raise ValueError("No uploads")
    return result

def verify(archive,expected):
    with zipfile.ZipFile(archive) as z:
        if len(z.namelist())!=len(expected) or set(z.namelist())!=set(expected):
            raise ValueError("Unexpected or missing image")
        for name,checksum in expected.items():
            if "\\" in name or ":" in name or ".." in Path(name).parts or Path(name).is_absolute():
                raise ValueError("Invalid filename")
            with z.open(name) as f:
                if digest(f)!=checksum: raise ValueError("Image checksum mismatch")

def backup(server):
    ident=stamp()
    folder=STORE/ident
    folder.mkdir(parents=True,exist_ok=False)
    images=inventory(UPLOADS)
    refs=references(server,"LuminaNovel",images)
    path=folder/"uploads.zip"
    with zipfile.ZipFile(path,"x",zipfile.ZIP_STORED) as z:
        for name in images: z.write(UPLOADS/name,name)
    verify(path,images)
    filename=f"LuminaNovel_{ident}.bak"
    # The SQL Server service writes only in its own configured backup directory.
    sql(server,f"""
    DECLARE @bak nvarchar(4000)=N'{filename}';
    IF DB_ID('LuminaNovel') IS NULL THROW 51000, 'Missing source', 1;
    BACKUP DATABASE [LuminaNovel] TO DISK=@bak WITH COPY_ONLY, CHECKSUM;
    RESTORE VERIFYONLY FROM DISK=@bak WITH CHECKSUM;
    """)
    if inventory(UPLOADS)!=images: raise RuntimeError("Uploads changed during backup")
    if references(server,"LuminaNovel",images)!=refs: raise RuntimeError("SQL references changed")
    (folder/"verified.json").write_text(json.dumps(dict(backup=filename,images=images,refs=refs),indent=2),encoding="utf8")
    print("Verified",ident,filename,len(images),"files")

def restore(server,ident):
    db=target("LuminaV39_QA_"+ident)
    folder=STORE/ident
    meta=json.loads((folder/"verified.json").read_text(encoding="utf8"))
    if meta["backup"]!=f"LuminaNovel_{ident}.bak": raise ValueError("Unexpected backup")
    path=folder/"uploads.zip"
    verify(path,meta["images"])
    dest=folder/"qa-uploads"
    if dest.exists(): raise FileExistsError(dest)
    sql(server,f"""
    DECLARE @bak nvarchar(4000)=N'LuminaNovel_{ident}.bak',
            @mdf nvarchar(4000)=CONVERT(nvarchar(3900),SERVERPROPERTY('InstanceDefaultDataPath'))+N'{db}.mdf',
            @ldf nvarchar(4000)=CONVERT(nvarchar(3900),SERVERPROPERTY('InstanceDefaultLogPath'))+N'{db}_log.ldf';
    IF DB_ID('{db}') IS NOT NULL THROW 51001, 'Target exists', 1;
    RESTORE VERIFYONLY FROM DISK=@bak WITH CHECKSUM;
    RESTORE DATABASE [{db}] FROM DISK=@bak WITH CHECKSUM,
      MOVE 'LuminaNovel' TO @mdf, MOVE 'LuminaNovel_log' TO @ldf, RECOVERY;
    DBCC CHECKDB ([{db}]) WITH NO_INFOMSGS, ALL_ERRORMSGS;
    """)
    dest.mkdir(exist_ok=False)
    with zipfile.ZipFile(path) as z: z.extractall(dest)
    if inventory(dest)!=meta["images"]: raise ValueError("Restore verification failed")
    refs=references(server,db,meta["images"])
    if meta.get("refs",refs)!=refs: raise RuntimeError("SQL references differ")
    print("Restored",db,len(meta["images"]),"files")
if __name__=="__main__":
    ap=argparse.ArgumentParser()
    ap.add_argument("--server",default="localhost")
    action=ap.add_mutually_exclusive_group(required=True)
    action.add_argument("--backup",action="store_true")
    action.add_argument("--restore-qa",metavar="ID")
    args=ap.parse_args()
    if args.backup: backup(args.server)
    else: restore(args.server,args.restore_qa)
