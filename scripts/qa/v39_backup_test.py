import importlib.util, sys, tempfile, unittest, zipfile
from pathlib import Path
from unittest.mock import patch
spec=importlib.util.spec_from_file_location("backup",Path(__file__).resolve().parents[1]/"windows"/"lumina_backup.py")
b=importlib.util.module_from_spec(spec)
spec.loader.exec_module(b)
class TestBackup(unittest.TestCase):
    def test_names(self):
        self.assertNotEqual(b.stamp(),b.stamp())
        for name in ("LuminaNovel","master","LuminaV39_QA_..","LuminaV39_QA_bad;"):
            with self.assertRaises(ValueError): b.target(name)
    def test_fail(self):
        with patch.object(b.subprocess,"run",side_effect=b.subprocess.CalledProcessError(1,"sqlcmd")):
            with self.assertRaises(b.subprocess.CalledProcessError): b.sql("localhost","SELECT 1")
    def test_missing_asset(self):
        with tempfile.TemporaryDirectory() as d:
            p=Path(d)/"images.zip"
            with zipfile.ZipFile(p,"x") as z: z.writestr('studio/a.jpg',b'a')
            with self.assertRaises(ValueError): b.verify(p,{'studio/b.jpg':'missing'})
if __name__=="__main__": unittest.main()