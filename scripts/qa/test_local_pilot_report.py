import unittest
from local_pilot_report import report, blind, load_bundle, review_plan, check_reviews


class PilotReportTests(unittest.TestCase):
    def setUp(self):
        self.cases = [{'id':'c','input':'hello','context':[],'must':['xin chào'],'group':'translation','task':'translate'}]
        self.rows = [dict(caseId='c',repeat=i,provider='model',text='xin chào',requestId=str(i),
                          attempt=1, eval_count=25, decode_ms=500, wall_ms=500+i,
                          done='stop', schemaPass=None, verdict='review') for i in range(3)]

    def test_blind(self):
        answers, key = blind(self.cases, self.rows, {"translate":"Dịch"})
        self.assertEqual(len(answers),3)
        for item in answers:
            self.assertNotIn('provider',item)
            self.assertNotIn('requestId',item)
        self.assertEqual(set(key.values()),{'0','1','2'})

    def test_metrics(self):
        a=report(self.rows)
        self.assertEqual(a,report(list(reversed(self.rows))))
        self.assertEqual(a['tokens_s'],50)
        self.assertEqual(a['p50_ms'],501)
        self.assertEqual(a['review'],3)

    def test_second_read(self):
        packet,key=blind(self.cases,self.rows,{"translate":"Dịch"})
        sample=review_plan(packet,key,self.rows,self.cases)
        self.assertEqual(len(sample),1)
        grades=[dict(r,reviewer='first',fidelity=2,naturalness=1) for r in packet]
        with self.assertRaises(ValueError):
            check_reviews(packet, grades, sample, sample)
        other=[dict(r, reviewer='second',fidelity=2,naturalness=1) for r in sample]
        self.assertTrue(check_reviews(packet,grades,sample,other)['accepted'])
        other[0]['criticalFlags']=['wrong role']
        self.assertFalse(check_reviews(packet,grades,sample,other)['accepted'])
        other[0]['text']='changed'
        with self.assertRaises(ValueError):
            check_reviews(packet,grades,sample,other)

    def test_integrity(self):
        for bad in [self.rows[:-1], [*self.rows[:2],self.rows[0]]]:
            with self.assertRaises(ValueError):
                load_bundle(bad,self.cases,['model'])
