import json
from pathlib import Path
import tempfile
import unittest
from run import schedule, checkpoint, parse_response, run_block, MODELS, PILOT, read_rows


class RunTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        self.model = MODELS[0]
        self.cases = read_rows(PILOT)
        self.ok = dict(model=self.model, done=True, done_reason="stop",
                       message={"content":"text"}, eval_count=1, prompt_eval_count=2,
                       load_duration=1, prompt_eval_duration=2, eval_duration=3)

    def test_manifest(self):
        checkpoint(self.root, {"a":1}, False)
        with self.assertRaises(FileExistsError):
            checkpoint(self.root, {"a":1}, False)
        with self.assertRaises(ValueError):
            checkpoint(self.root, {"a":2}, True)
        (self.root/"attempts.jsonl").write_bytes(b'{"bad"')
        with self.assertRaises(ValueError):
            checkpoint(self.root, {"a":1}, True)

    def test_schedule(self):
        blocks=list(schedule(MODELS,False))
        self.assertEqual(len(blocks),9)
        self.assertEqual(len(set(blocks)),9)
        self.assertEqual([m for r,m,s in blocks if r==1],list(MODELS[1:]+MODELS[:1]))
        self.assertEqual({s for r,m,s in schedule(MODELS, True)},{42})

    def test_parse(self):
        for diff in (dict(model='other'),dict(eval_duration=None),dict(done=False),dict(error='bad')):
            with self.assertRaises(ValueError):
                parse_response(self.model, {**self.ok,**diff})
        self.assertEqual(parse_response(self.model,{**self.ok,"done_reason":"length"})["done"],"length")

    def test_busy_or_disconnected(self):
        for busy in (True,False):
            calls=[]
            def api(path,body=None):
                calls.append(path)
                if path=='ps':
                    return {"models":[{}] if busy else []}
                raise TimeoutError()
            with self.assertRaises((RuntimeError, TimeoutError)):
                run_block(api,self.root,self.cases[:1],0,self.model,17)
            self.assertNotIn('generate',calls)

    def test_bad_timer_is_quarantined_without_guessing_a_value(self):
        def api(path,body=None):
            if path=='ps':
                return {'models':[]}
            return {**self.ok,'load_duration':-1}
        with self.assertRaises(ValueError):
            run_block(api,self.root,self.cases[:1],0,self.model,17)
        problem, = read_rows(self.root/'invalid.jsonl')
        self.assertEqual(problem['fields']['load_duration'],-1)
        self.assertEqual(problem['caseId'],self.cases[0]['id'])
        self.assertNotIn('text',problem)
        self.assertFalse((self.root/'attempts.jsonl').exists())

    def test_unload_when_confirmed(self):
        calls=[]
        def api(path,body=None):
            calls.append(path)
            if path=='ps':
                return {'models': [{'name':self.model}] if calls[-2:-1]==['chat'] else []}
            if path=='chat':
                self.assertNotIn('must',json.dumps(body))
                return self.ok
            return {}
        run_block(api,self.root,self.cases[:1],0,self.model,17)
        self.assertEqual(calls,['ps','chat','ps','generate','ps'])
        self.assertEqual(len(read_rows(self.root/'attempts.jsonl')),1)
