import unittest
from score import summarize, grade_attempt
from suite import read_rows, PILOT


class ScoreTests(unittest.TestCase):
    def test_grades(self):
        rows = [dict(caseId='a', repeat=i, attempt=1, verdict='pass') for i in range(3)]
        self.assertEqual(summarize(rows, ['a'])['stable'], 1)
        self.assertEqual(summarize(rows[:2], ['a'])['missing'], 1)
        with self.assertRaises(ValueError):
            summarize(rows+rows[:1], ['a'])
        rows[1]['verdict']='fail'
        self.assertEqual(summarize(rows, ['a'])['stable'], 0)
        rows[1]['verdict']='review'
        self.assertEqual(summarize(rows, ['a'])['pending'], 1)
        for r in rows:
            r['verdict']='fail'
        self.assertEqual(summarize(rows, ['a'])['zero'], 1)

    def test_review(self):
        cases=read_rows(PILOT)
        def grade(i, text, **kw):
            return grade_attempt(cases[i], dict(text=text,done='stop',**kw))['verdict']
        self.assertEqual(grade(0,'Mira treo áo sau cửa.'),'review')
        self.assertEqual(grade(0,'abc',error='timeout'),'fail')
        self.assertEqual(grade(20,'[]'),'fail')
        self.assertEqual(grade(24,'[{"id":"x4","original":"Dây","translated":"Do not touch the wire!"}]'),'fail')
        self.assertEqual(grade(22,'{"prompt_en":"rain","negative_extra":"noise","scene_category":"character"}'),'review')
        self.assertEqual(grade(23,'{"panels":null}'),'fail')
        self.assertEqual(grade(21,'{"segments": [null]}'),'fail')
        self.assertEqual(grade(25,'Đợi tôi nhé\nĐợi tôi với'),'review')
