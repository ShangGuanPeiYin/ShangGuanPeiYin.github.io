"""No game or real screenshots needed to exercise the two-stage scan."""
from pathlib import Path
import sys
import unittest
from unittest.mock import Mock, patch

import numpy as np
from PIL import Image

sys.path.insert(0,str(Path(__file__).resolve().parents[2]/'tools/tiaolv-scan'))
from mobile import FILTER_CLOSE, WORN, preset, scan_collection


def page(point=None, filtered=False, comparison=False):
    a = np.full((1080,1920,3),25,np.uint8)
    a[27:76,1261:1391:4] = 220
    if filtered:
        for i in range(22):
            a[439+i,1772+i] = a[439+i,1793-i] = 190
    else:
        a[435:465,1420:1640:5] = 155
    if point:
        for x in ([234,686] if comparison else [686]):
            a[50:150,x:x+220:4] = 155
            a[246:650,x:x+440] = 225
    for x,y in list(WORN)+[(1298+round(93.8*c),round(528+93.75*r)) for r in range(5) for c in range(6)]:
        a[y-32:y+32,x-30:x+30:4] = 130
        a[y+36:y+39,x-32:x+32] = 210
        if (x,y)==point:
            a[y-40:y+41,x-41:x-39] = a[y-40:y+41,x+39:x+41] = 240
            a[y-41:y-39,x-40:x+41] = a[y+39:y+41,x-40:x+41] = 240
    return Image.fromarray(a)


class Device:
    def __init__(self):
        self.ref = self.current = page()
        self.actions = []
        self.layout = preset(self.ref)

    def capture(self):
        return self.current

    def click(self,point):
        self.actions.append(point)
        if point in WORN:
            self.current = page(point,filtered=True)
        elif point==FILTER_CLOSE:
            self.current = page(filtered=self.actions[-2]!=FILTER_CLOSE)
        else:
            self.current = page(point,comparison=True)
            self.current.paste((190+len(self.actions)%2*35,)*3,(710,360,1040,505))


def detail(n):
    stats = ["劲 60.0","体 56","会心率 10%","势 78.1","敏 75.7"][:n]
    return dict(stats=[dict(text=x) for x in stats],title=[])


@patch('mobile.time.sleep')
class CollectionTest(unittest.TestCase):
    def setUp(self):
        self.device = Device()
        self.ocr = Mock()
        self.ocr.text_rec.side_effect = lambda parts: ([(x,.99) for x in
            (['培养','装备','所有部位 30/204'] if len(parts)==3 else ['装备中'])],0)
        self.saved = []
        self.progress = Mock()

    def run_scan(self,trial=False):
        return scan_collection(self.device,self.device.layout,self.device.ref,self.ocr,
                               self.saved.append,self.progress,pages=1,trial=trial)

    def test_short_bag_and_mid_scan_guards(self,_):
        frame = page()
        frame.paste("black",(1257,575,1812,951))
        grid = preset(frame)
        self.assertEqual(grid.worn,WORN)
        selected = page((1298,528),comparison=True)
        grid.check_page(selected,frame)
        with self.assertRaises(InterruptedError):
            grid.check_page(page((1298,528),filtered=True,comparison=True),frame)
        changed = selected.copy()
        changed.paste("black",(1418,430,1653,470))
        with self.assertRaises(InterruptedError):
            grid.check_page(changed,frame)
        selected.paste("black",(1252,225,1341,320))
        with self.assertRaises(InterruptedError):
            grid.check_page(selected,frame)

    def test_requires_all_slots_before_touch(self,_):
        self.ocr.text_rec.side_effect = lambda parts: ([('培养',1),('装备',1),('武器',1)],0)
        with self.assertRaisesRegex(InterruptedError,'所有部位'):
            self.run_scan()
        self.assertEqual(self.device.actions,[])

    def test_unexpected_screen_stops_before_second_touch(self,_):
        self.device.click = Mock()
        with self.assertRaisesRegex(InterruptedError,'选中框'):
            self.run_scan()
        self.device.click.assert_called_once_with(WORN[0])

    def test_trial_counts_skipped_cells_without_recording_them(self,_):
        with patch('mobile.read_card',side_effect=[detail(1),detail(4)]):
            self.assertIn("试扫结束",self.run_scan(True))
        self.assertEqual(self.device.actions,[(1298,528),(1392,528)])
        self.assertEqual(self.saved,[])

    def test_equipped_and_bag_with_partial_rows(self,_):
        with patch('mobile.read_card',side_effect=[detail(1)]+[detail(5)]*7+[detail(4)]+[detail(5)]*29):
            self.run_scan()
        self.assertEqual(self.device.actions[:11],[*WORN,FILTER_CLOSE,FILTER_CLOSE,(1298,528)])
        self.assertEqual(len(self.device.actions),40)
        self.assertEqual([x['sourceIndex'] for x in self.saved if x['source']=='equipped'],list(range(2,9)))
        self.assertEqual([x['sourceIndex'] for x in self.saved if x['source']=='backpack'],list(range(2,31)))
        self.progress.assert_called_with({'equipped':8,'backpack':30},{'equipped':7,'backpack':29})
