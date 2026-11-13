"""Project labels are optional metadata, never execution permissions."""
import json
import os
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch
from coding_projects import chat_project, project_metadata


class ProjectLabelsTests(unittest.TestCase):
    def test_explicit_assignments_distinguish_projects_sharing_a_folder(self):
        catalog={'one':{'name':'First project','rootPaths':['shared']},'two':{'name':'Second project','rootPaths':['shared']}}
        metadata={'local-projects':catalog,'thread-project-assignments':{'chat':{'projectId':'one'}},'projectless-thread-ids':['chat']}
        self.assertEqual(chat_project({'id':'chat','projectId':'two'},metadata)['name'],'Second project')
        self.assertIsNone(chat_project({'id':'chat'},metadata))
        metadata['projectless-thread-ids']=[]
        self.assertEqual(chat_project({'id':'chat'},metadata)['id'],'one')
        self.assertIsNone(chat_project({'projectId':'removed'},metadata))
        self.assertIsNone(chat_project({'projectId':[]},metadata))

    def test_known_roots_unknown_folders_and_ambiguous_roots(self):
        with tempfile.TemporaryDirectory() as directory:
            root=Path(directory);child=root/'child';child.mkdir()
            metadata={'local-projects':{'one':{'name':'Named project','rootPaths':[str(root)]}}}
            self.assertEqual(chat_project({'cwd':str(child)},metadata)['name'],'Named project')
            metadata['local-projects']['two']={'name':'Second project','rootPaths':[str(root),None]}
            self.assertIsNone(chat_project({'cwd':str(root)},metadata))
            self.assertIsNone(chat_project({'cwd':str(child)},metadata))
            (child/'package.json').write_text('{}')
            self.assertEqual(chat_project({'cwd':str(child)},metadata)['path'],str(child.resolve()))
            metadata['projectless-thread-ids']=['chat']
            self.assertIsNone(chat_project({'id':'chat','cwd':str(child)},metadata))
            self.assertIsNone(chat_project({'cwd':str(root/'missing')},metadata))
            self.assertIsNone(chat_project({},metadata))

    def test_reader_tolerates_missing_or_invalid_metadata_and_does_not_modify_it(self):
        with tempfile.TemporaryDirectory() as directory,patch.dict(os.environ,{'CODEX_HOME':directory}):
            path=Path(directory)/'.codex-global-state.json'
            self.assertEqual(project_metadata(),{})
            path.write_text('{broken',encoding='utf-8');self.assertEqual(project_metadata(),{})
            data={'local-projects':{'one':{'name':'Example'}},'unrelated':'private'}
            path.write_text(json.dumps(data),encoding='utf-8');before=path.read_bytes()
            self.assertNotIn('unrelated',project_metadata());self.assertEqual(path.read_bytes(),before)
