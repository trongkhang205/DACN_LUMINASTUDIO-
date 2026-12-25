import json
import tempfile
import unittest
from pathlib import Path
from suite import validate_suite, read_rows, message, PILOT


class SuiteTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.path = Path(temp.name, 'pilot.jsonl')
        self.rows = read_rows(PILOT)

    def write(self):
        self.path.write_text(''.join(json.dumps(x, ensure_ascii=False)+'\n' for x in self.rows), encoding='utf8')

    def test_roundtrip(self):
        for text in ['Đừng đi', '七時半', '从来没有', '안녕', 'Why?']:
            self.rows[0]['input'] = text
            self.write()
            self.assertEqual(read_rows(self.path)[0]['input'], text)
            self.assertEqual(validate_suite(self.path, [])['count'], 30)
        self.assertNotIn('must', message(self.rows[0]))

    def test_bad(self):
        for key, value in [('input','?????'), ('id',self.rows[1]['id']),
                           ('must',[]), ('group','invalid'), ('family', self.rows[1]['family']),
                           ('input',self.rows[1]['input']), ('source','')]:
            with self.subTest(key=key):
                self.rows = read_rows(PILOT)
                self.rows[0][key] = value
                self.write()
                with self.assertRaises(ValueError):
                    validate_suite(self.path, [])

    def test_context(self):
        row = self.rows[5]
        self.assertEqual(message(row)['user'], row['input'])
        self.assertIn(row['context'][0], message(row)['system'])

    def test_overlap(self):
        self.path.write_text(json.dumps({'messages':[{}, {'content':' '+self.rows[0]['input']+' '}]}), encoding='utf8')
        with self.assertRaises(ValueError):
            validate_suite(PILOT,[self.path])

    def test_bad_encoding(self):
        self.path.write_bytes(b'\xff')
        with self.assertRaises(UnicodeError):
            read_rows(self.path)
