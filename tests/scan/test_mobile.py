"""Synthetic layout tests. The private recording is never packaged."""
from pathlib import Path
import sys
import unittest

import numpy as np
from PIL import Image

sys.path.insert(0,str(Path(__file__).resolve().parents[2]/'tools/tiaolv-scan'))
from unittest.mock import Mock
from inventory import scan
from mobile import has_card, preset, read_card, project
from replay import stable_cards


def screen(score=80, offset=0, selected=0):
    image = np.full((592,1280,3),25,np.uint8)
    for x in (173,477):
        image[26:98,x:x+124:3] = 145
        image[161:482,x:x+278] = 225
    image[119:152,480:566] = score
    image[8:45,856:937:4] = 220
    for y in (378,442,505):
        for x in range(879,1195,63):
            image[y-2+offset:y+2+offset,x-22:x+22] = 185
    if selected is not None:
        x = 879 + selected*63
        image[326:383,x-28:x+29] = 211
        image[328:381,x-26:x+27] = 58
    return Image.fromarray(image)


class MobileTest(unittest.TestCase):
    def test_mumu_1080_grid_and_empty_tail(self):
        a = np.full((1080,1920,3),25,np.uint8)
        a[27:76,1261:1391:4] = 220
        for x in (234,686):
            a[50:150,x:x+220:4] = 155
            a[246:610,x:x+440] = 225
        for y in (528,622,716,810,903):
            for x in (1298,1392,1486,1580,1673,1767):
                if x==1767 and y>=810:
                    continue
                a[y-32:y+32,x-30:x+30:4] = 130
                a[y+36:y+39,x-32:x+32] = 210
            if y==810:
                frame = Image.fromarray(a)
                grid = preset(frame)
                self.assertEqual(grid.rows,4)
                self.assertTrue(grid.empty(frame,grid.last))
                self.assertFalse(grid.empty(frame,grid.first))
                empty = frame.copy()
                empty.paste("black",(1260,490,1336,566))
                device = Mock()
                device.capture.return_value = empty
                self.assertIn("空格",scan(device,grid,frame,None,None))
                device.click.assert_not_called()
                device.scroll.assert_not_called()
                a[778:842,1737:1797:4] = 130
                a[846:849,1735:1799] = 210
        frame = Image.fromarray(a)
        grid = preset(frame)
        self.assertEqual(grid.rows,5)
        self.assertEqual(grid.last,(1767,903))
        a[550:580,1260:1340] = 25
        self.assertIsNone(preset(Image.fromarray(a)))

    def test_grid_and_selection(self):
        image = screen()
        layout = preset(screen(selected=None))
        self.assertEqual(layout.first,(879,354))
        self.assertEqual(layout.last,(1194,482))
        self.assertEqual(project((1920,1080),(879,354)),(1188,646))
        self.assertTrue(layout.selected(image,layout.first))
        self.assertFalse(layout.selected(image,(942,354)))
        with self.assertRaises(InterruptedError):
            layout.read_detail(image,None,(942,354))
        self.assertIsNone(preset(screen(offset=-19,selected=None)))
        self.assertIsNone(preset(Image.new('RGB',(1280,592))))

    def test_probe_and_interrupted_comparison(self):
        ref = screen(selected=None)
        self.assertIs(type(has_card(ref)), bool)
        for x in (173,477):
            changed = ref.copy()
            changed.paste("black",(x,205,x+273,377))
            device = Mock()
            device.capture.return_value = changed
            with self.assertRaisesRegex(InterruptedError, "双栏"):
                scan(device,preset(ref),ref,None,None)
            device.click.assert_not_called()
            device.scroll.assert_not_called()

    def test_chengyin_status(self):
        for status in ("已承音","未承音","可承音","需承音","承音"):
            words = ["伞","120阶"+status,"套装"] + [""]*11
            ocr = Mock()
            ocr.text_rec.return_value = ([(word,.99) for word in words],0)
            item = read_card(screen(),ocr)
            expected = "已承音" if status=="承音" else status
            self.assertEqual(item["title"][1]["text"],"120阶"+expected)

    def test_same_stats_different_score(self):
        frames = [screen(80),screen(80),screen(80),screen(120),screen(120),screen(120)]
        self.assertEqual(len(list(stable_cards(enumerate(frames)))),2)

    def test_armor_with_banner(self):
        frame = screen()
        frame.paste('black',(480,229,494,243))
        frame.paste('black',(478,267,494,287))
        frame.paste('black',(628,168,760,200))
        frame.paste('red',(695,298,756,309))
        class Recognizer:
            def text_rec(_,crops):
                self.assertEqual(crops[8][10,20].tolist(),[0,0,255])
                words = ['冠胃','120阶','精准率荐','[转|劲荐','套装']+['']*3+['11.7%','88.4']+['']*4
                return [(word,.99) for word in words],0
        item = read_card(frame,Recognizer())
        self.assertEqual([row['text'] for row in item['title']],['冠胄'])
        self.assertEqual([row['text'] for row in item['stats']],['精准率 11.7%','[转]劲 88.4'])


if __name__=='__main__':
    unittest.main()
