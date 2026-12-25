import unittest
from consistency_metrics import signals, paired_interval, agreement


class Metrics(unittest.TestCase):
    def test_preserves_subject_and_negation(self):
        case = dict(id='pilot-11', group='facts', must=[])
        def test(text):
            return signals(case, dict(done='stop',text=text))
        self.assertFalse(test('Chuyến phà đến lúc 20h40, không phải lúc 20h14.'))
        self.assertTrue(test('Chuyến phà đến lúc 20h14, không phải lúc 20h40.'))
        self.assertTrue(test('Xe buýt đến lúc 20h40, không phải lúc 20h14.'))

    def test_short_names(self):
        a=dict(id='d660',group='names',family='alias',must=['An','ông'])
        self.assertTrue(signals(a,dict(done='stop',text='Anh không biết.')))
        self.assertFalse(signals(a,dict(done='stop',text='An thưa ông.')))

    def test_bad_shape(self):
        c=dict(id='pilot-23',group='structured',must=[])
        self.assertTrue(signals(c,dict(done='stop',text='{}',schemaPass=True)))
        self.assertTrue(signals(c,dict(done='length',text='green bicycle',schemaPass=True)))

    def test_pairs(self):
        a={'a':1,'b':1,'c':1}
        b={'a':0,'b':0,'c':0}
        assignments={'a':('x','1'),'b':('x','1'),'c':('y','2')}
        self.assertEqual(paired_interval(a,b,assignments,100),[100,100])
        self.assertEqual(paired_interval(b,a,assignments,100),[-100,-100])
        with self.assertRaises(ValueError):
            paired_interval(a,{},assignments,100)

    def test_incomplete(self):
        self.assertFalse(agreement([[],[]]))
        self.assertFalse(agreement([[],['wrong'],[]]))
        self.assertTrue(agreement([[],[],[]]))
