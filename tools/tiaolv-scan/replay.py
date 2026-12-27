"""Read-only replay of a local game recording, without a Windows client or input calls."""
import argparse
from pathlib import Path

import cv2
from PIL import Image
from rapidocr_onnxruntime import RapidOCR

from inventory import checkpoint, difference, gray, has_full_affixes
from mobile import has_card, read_card, region


def stable_cards(frames):
    previous = score = None
    best = None
    quality = -1
    for seconds, frame in frames:
        card = region(frame,(478,236,759,439)) if has_card(frame) else None
        # Same-name items can differ by only one digit in a single stat.
        current_score = region(frame,(480,119,566,152)) if card else None
        if (card is None or previous is None or difference(card,previous)>3.8
                or difference(current_score,score)>10):
            if best is not None:
                yield best
            best = None
            quality = -1
        else:
            # Prefer frames with an unobstructed grade, then the latest stable frame.
            visible = gray(region(frame,(624,168,757,193))).mean()>200
            if int(visible)>=quality:
                quality = int(visible)
                best = seconds, frame
        previous,score = card,current_score
    if best is not None:
        yield best


def frames(path):
    cap = cv2.VideoCapture(str(path))
    try:
        fps = cap.get(cv2.CAP_PROP_FPS)
        if not cap.isOpened() or not 1<=fps<=240:
            raise ValueError("视频无法打开或帧率异常")
        step = max(1,round(fps/10))
        i = 0
        while cap.grab():
            if i%step==0:
                ok,frame = cap.retrieve()
                if not ok:
                    raise ValueError("视频解码失败")
                yield round(i/fps,3),Image.fromarray(cv2.cvtColor(frame,cv2.COLOR_BGR2RGB))
            i += 1
    finally:
        cap.release()


def replay(path, out):
    ocr = RapidOCR(intra_op_num_threads=2,inter_op_num_threads=1)
    records = []
    for seconds, image in stable_cards(frames(path)):
        data = read_card(image,ocr)
        if not has_full_affixes(data):
            continue
        source = "背包" if has_card(image,True) else "单栏"
        data["title"].insert(0,dict(text=f"{seconds:.2f}秒 · {source}",confidence=1))
        data["seconds"] = seconds
        records.append(data)
        print(" | ".join(line['text'] for line in data['title']+data['stats']),flush=True)
        if len(records)>=500:
            raise ValueError("录屏过长，请分段处理（每段少于 500 次选中）")
    if not records:
        raise ValueError("未识别到稳定且主副词条齐全的装备详情，请检查分辨率与录屏内容")
    checkpoint(out,records,"只提取录屏中实际打开的装备，请逐件核对品质、等级、承音和词条")


if __name__=="__main__":
    parser=argparse.ArgumentParser()
    parser.add_argument('video',type=Path)
    parser.add_argument('out',type=Path)
    args=parser.parse_args()
    if args.out.exists() or args.out.suffix.lower()!='.json':
        parser.error("请指定一个尚不存在的 JSON 文件")
    replay(args.video,args.out)
