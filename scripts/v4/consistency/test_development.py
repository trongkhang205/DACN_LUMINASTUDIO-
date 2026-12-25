from pathlib import Path
from tempfile import TemporaryDirectory
import json
import unittest

from suite import validate_suite, read_rows, PILOT
from development import validate_pack, select_cases


class DevelopmentTests(unittest.TestCase):
    def test_family_split(self):
        rows=read_rows(PILOT)
        rows[1]["family"]=rows[0]["family"]
        with TemporaryDirectory() as folder:
            path=Path(folder)/"x"
            path.write_text("\n".join(map(json.dumps,rows)),encoding="utf8")
            with self.assertRaises(ValueError):
                validate_suite(path, [])
            with self.assertRaises(ValueError):
                validate_suite(path,[PILOT])

    def test_skip_closed_data(self):
        with self.assertRaises(ValueError):
            select_cases("holdout")

    def test_pack(self):
        from suite import DATA
        folder=DATA/"consistency/suite01"
        if not folder.exists():
            self.skipTest("local suite not present")
        self.assertEqual(validate_pack(folder)["dev"]["count"],400)
        self.assertEqual(len(select_cases("screen")),120)
        self.assertTrue({r['id'] for r in read_rows(PILOT)} <= {r['id'] for r in select_cases("screen")})
