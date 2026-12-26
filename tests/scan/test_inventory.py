from pathlib import Path
import json
import sys
import tempfile
import unittest
from unittest.mock import patch

import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT/'tools/tiaolv-scan'))
from inventory import Layout, scan, scroll_shift, read_lines, checkpoint, thumbnail


class Device:
    def __init__(self):
        # Four rows, three columns visible in a seven-row bag.
        self.background = Image.fromarray(np.random.default_rng(9).integers(0,255,(800,600,3),dtype=np.uint8))
        self.layout = Layout((50,50),(250,350),3,4,(320,0,500,40),(320,40,550,220),(320,300,500,340))
        self.offset = 0
        self.clicked = []

    def capture(self):
        frame = self.background.crop((0,0,600,400))
        frame.paste(self.background.crop((0,self.offset,300,self.offset+400)))
        frame.paste((len(self.clicked)*9,)*3,self.layout.stats)
        return frame

    def click(self, point):
        self.clicked.append((point[0],point[1]+self.offset))

    def scroll(self, start,end):
        self.offset = min(self.offset+145,300)


class Tests(unittest.TestCase):
    @patch('inventory.time.sleep',return_value=None)
    def test_variable_scroll(self,_):
        dev, items = Device(), []
        msg = scan(dev, dev.layout,dev.capture(),lambda *a,**kw:([],None), items.append)
        self.assertIn("无变化",msg)
        self.assertEqual(dev.clicked,[(x,y) for y in range(50,700,100) for x in (50,150,250)])
        self.assertEqual(len(items),21)
        self.assertFalse(any(item['unchanged'] for item in items))

    @patch('inventory.time.sleep',return_value=None)
    def test_interrupt_before_click(self,_):
        dev=Device()
        ref=dev.capture()
        ref.paste((0,0,0),(321,301,488,330))
        with self.assertRaisesRegex(InterruptedError,"定位"):
            scan(dev,dev.layout,ref,None,None)
        self.assertEqual(dev.clicked,[])
        with self.assertRaises(InterruptedError):
            scroll_shift(dev.capture().crop(dev.layout.grid),dev.background.crop((10,410,290,794)),100)

    def test_no_motion(self):
        dev=Device()
        img=dev.capture()
        self.assertEqual(scroll_shift(img,img,100),0)

    def test_group_and_save(self):
        words=[([[x,y],[x+20,y],[x+20,y+10],[x,y+10]],s,.99) for x,y,s in
               [(120,9,'61.2'),(30,8,'最大外功攻击'),(50,35,'劲')]]
        image=Device().capture()
        result=read_lines(lambda *a,**kw:(words,None),image)
        self.assertEqual([row['text'] for row in result],['最大外功攻击 61.2','劲'])
        with tempfile.TemporaryDirectory() as folder:
            file=Path(folder)/'scan.json'
            checkpoint(file,[{'stats':result}],'测试')
            self.assertEqual(json.loads(file.read_text(encoding='utf-8'))['items'][0]['stats'],result)

    def test_real_sample(self):
        from rapidocr_onnxruntime import RapidOCR
        image=Image.open(ROOT/'static/tools/yysls-tiaolv/assets/images/sample.jpg')
        rows=read_lines(RapidOCR(intra_op_num_threads=2,inter_op_num_threads=1),image)
        self.assertEqual(len(rows),6)
        for row, expected in zip(rows,('61.2','77.8','50.0','7.0%','8.3%','12.3')):
            self.assertTrue(row['text'].endswith(expected),row)
        self.assertIn('转',rows[1]['text'])
        self.assertIn('伞武学增效',rows[3]['text'])
        self.assertTrue(thumbnail(image,image).startswith('/9j/'))


if __name__=='__main__':
    unittest.main()
