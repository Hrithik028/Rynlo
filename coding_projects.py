"""Read-only project labels for the local Codex chat browser.

The app's optional sidebar metadata is a compatibility aid, not permission to
execute in a folder. Missing or ambiguous assignments stay unassigned.
"""
import json
import os
from pathlib import Path


def project_metadata():
    path=Path(os.environ.get('CODEX_HOME') or Path.home()/'.codex')/'.codex-global-state.json'
    try:
        if path.stat().st_size>10_000_000:return {}
        value=json.loads(path.read_text(encoding='utf-8'))
        return {key:value.get(key) for key in ('local-projects','thread-project-assignments','projectless-thread-ids')} if isinstance(value,dict) else {}
    except (OSError,ValueError):return {}


def chat_project(thread,metadata):
    catalog=metadata.get('local-projects') or {}
    if not isinstance(catalog,dict):catalog={}
    assignments=metadata.get('thread-project-assignments') or {}
    if not isinstance(assignments,dict):assignments={}
    assignment=assignments.get(thread.get('id'))
    explicit=thread.get('projectId')
    # The current app-server assignment takes priority over legacy sidebar data.
    if not explicit and thread.get('id') in (metadata.get('projectless-thread-ids') or []):return None
    if not explicit and isinstance(assignment,dict):explicit=assignment.get('projectId')
    def row(key,value):
        roots=value.get('rootPaths') or []
        return {'id':str(key)[:200],'name':str(value.get('name') or 'Project')[:200],'path':str(roots[0])[:1000] if isinstance(roots,list) and roots else ''}
    if explicit:
        if not isinstance(explicit,str):return None
        value=catalog.get(explicit)
        if isinstance(value,dict):return row(explicit,value)
        # A removed/unknown project must not be silently assigned to another one.
        return None
    folder=thread.get('cwd')
    if not isinstance(folder,str) or not folder.strip():return None
    try:
        cwd=Path(folder).resolve()
        if not cwd.is_dir() or cwd==Path.home().resolve():return None
        matches=[]
        for key,value in catalog.items():
            if not isinstance(value,dict) or not isinstance(value.get('rootPaths'),list):continue
            for root in value['rootPaths']:
                if not isinstance(root,str):continue
                path=Path(root).resolve()
                if cwd==path or path in cwd.parents:matches.append((len(path.parts),key,value))
        if matches:
            depth=max(x[0] for x in matches);closest={x[1]:x[2] for x in matches if x[0]==depth}
            if len(closest)==1:
                key,value=next(iter(closest.items()));return row(key,value)
            # Shared roots cannot identify which sidebar project owns a chat.
            if any(Path(root).resolve()==cwd for value in closest.values() for root in value['rootPaths'] if isinstance(root,str)):return None
        if any((cwd/marker).exists() for marker in ('.git','package.json','pyproject.toml','requirements.txt','Cargo.toml','go.mod','hub.py')):
            return {'id':'folder:'+str(cwd)[:1000],'name':cwd.name or str(cwd),'path':str(cwd)[:1000]}
    except (OSError,ValueError,TypeError):pass
    return None
