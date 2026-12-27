"""Scan only the calibrated grid. Keep uncertain results for review."""
from dataclasses import dataclass
import base64
import io
import json
from pathlib import Path
import time

import cv2
import numpy as np
from PIL import Image


def gray(image):
    return np.asarray(image.convert("L"), dtype=np.float32)


def difference(a, b):
    return float(np.abs(gray(a)-gray(b)).mean())


def scroll_shift(before, after, pitch):
    """Match the overlapping lower strip including the icons across columns."""
    a, b = gray(before), gray(after)
    if np.abs(a-b).mean() < 2.5:
        return 0
    size = round(pitch*.85)
    strip = a[-size:]
    if strip.std() < 6:
        raise InterruptedError("网格纹理不足，无法判断滚动距离")
    scores = cv2.matchTemplate(b, strip, cv2.TM_CCOEFF_NORMED)[:, 0]
    y = int(scores.argmax())
    shift = len(scores)-1-y
    other = np.abs(np.arange(len(scores))-y) > max(4, pitch*.15)
    if scores[y] < .68 or np.any(scores[other] > scores[y]-.035):
        raise InterruptedError("翻页重叠不明确，已保留已扫结果，请从此页继续")
    # Confirm across all overlapping rows (a repeated icon alone is insufficient).
    overlap = a[shift:]
    if np.abs(overlap-b[:len(overlap)]).mean() > 22:
        raise InterruptedError("翻页后网格未对齐，请从当前页继续")
    return shift


@dataclass
class Layout:
    bottom_margin = .32
    first: tuple
    last: tuple
    columns: int
    rows: int
    title: tuple
    stats: tuple
    anchor: tuple

    def __post_init__(self):
        if not (2 <= self.columns <= 20 and 2 <= self.rows <= 20):
            raise ValueError("完整行列数应为 2 至 20")
        self.dx = (self.last[0]-self.first[0])/(self.columns-1)
        self.dy = (self.last[1]-self.first[1])/(self.rows-1)
        if min(self.dx,self.dy) < 24:
            raise ValueError("请按顺序标出左上和右下两格的中心")
        self.grid = (round(self.first[0]-.4*self.dx),round(self.first[1]-.42*self.dy),
                     round(self.last[0]+.4*self.dx),round(self.last[1]+.42*self.dy))

    def validate(self, frame):
        for box in (self.title,self.stats,self.anchor,self.grid):
            x,y,r,b = box
            if not (0 <= x < r <= frame.width and 0 <= y < b <= frame.height and min(r-x,b-y)>=12):
                raise ValueError("校准框越界或过小，请重新校准")
            if box is not self.grid:
                left, top, right, bottom = self.grid
                if max(x,left) < min(r,right) and max(y,top) < min(b,bottom):
                    raise ValueError("详情和定位标记必须在装备点击网格外")
        if gray(frame.crop(self.anchor)).std() < 10:
            raise ValueError("请用固定文字或图标作为定位标记，不要框选纯色区域")

    def check_page(self, frame, reference):
        """Additional guards for recognized layouts."""

    def empty(self, frame, point):
        return False

    def selected(self, frame, point):
        return False

    def read_detail(self, image, recognize, point):
        header, stats = image.crop(self.title), image.crop(self.stats)
        return dict(title=read_lines(recognize,header), stats=read_lines(recognize,stats),
                    image=thumbnail(header,stats))


def read_lines(recognize, crop):
    scale = max(1, min(3, round(640/crop.width)))
    image = crop.resize((crop.width*scale,crop.height*scale),Image.Resampling.LANCZOS)
    boxes, _ = recognize(cv2.cvtColor(np.asarray(image),cv2.COLOR_RGB2BGR), use_cls=False)
    words = []
    for corners, text, score in boxes or []:
        xs, ys = zip(*corners)
        words.append(((min(ys)+max(ys))/2,min(xs),max(ys)-min(ys),text,float(score)))
    rows = []
    for word in sorted(words):
        if not rows or word[0]-rows[-1][0][0] > .55*max(word[2],rows[-1][0][2]):
            rows.append([])
        rows[-1].append(word)
    return [{"text":" ".join(w[3] for w in sorted(row,key=lambda w:w[1])),
             "confidence":round(min(w[4] for w in row),3)} for row in rows]


def has_full_affixes(record):
    """Count one main and four substats; a Dingyin or set bonus never fills a slot."""
    import re
    import unicodedata

    # Match the ordinary stat pools and OCR aliases in backpack-scan.js.
    common = (r"最[大小](?:外功|无相|鸣金|裂石|牵丝|破竹)攻击|精准率|会心率|会意率|"
              r"[劲敏势御体]|气血最大值|最大气血值|气血上限|外功防御|生存向|生存类词条")
    sub_only = (r"(?:剑|枪|伞|扇|绳[标镖]|双刀|陌刀|横刀|唐刀|拳甲|手甲|鼓|舞绫鼓|盘龙[棍棒]|全)武学增[效伤]|"
                r"(?:全|单体类|群体类)奇术增伤|对首领单位增伤|对玩家单位增效")
    count = 0
    for row in record.get("stats", []):
        text = unicodedata.normalize("NFKC", row.get("text", ""))
        text = re.sub(r"[\s荐+:]", "", text)
        text = re.sub(r"^(?:\[转\]|【转】|转|主词条|调律)", "", text)
        match = re.fullmatch(r"([^\d]+)\d+(?:\.\d+)?%?", text)
        if not match:
            continue
        label = match[1]
        if re.fullmatch(common, label) or (count and re.fullmatch(sub_only, label)):
            count += 1
    return count == 5


def thumbnail(header, stats):
    image = Image.new("RGB",(max(header.width,stats.width),header.height+stats.height))
    image.paste(header)
    image.paste(stats,(0,header.height))
    image.thumbnail((540,520))
    output = io.BytesIO()
    image.save(output,"JPEG",quality=82)
    return base64.b64encode(output.getvalue()).decode("ascii")


def scan(device, layout, reference, recognize, emit, pages=40, delay=.55, expected=None):
    layout.validate(reference)
    marker = reference.crop(layout.anchor)
    def frame():
        image = device.capture()
        if image.size != reference.size or difference(marker,image.crop(layout.anchor)) > 17:
            raise InterruptedError("背包定位标记改变，已停止操作")
        layout.check_page(image,reference)
        return image

    x0,y0 = layout.first
    x1,y1 = layout.last
    pitch = layout.dy
    # Track the next unvisited row in viewport coordinates even for partial scrolls.
    next_y = y0
    previous = None
    repeats = visited = 0
    for page in range(pages):
        while next_y <= y1 + layout.bottom_margin*pitch:
            for col in range(layout.columns):
                point = (round(x0+col*layout.dx),round(next_y))
                before = frame()
                if expected is not None and visited>=expected:
                    if not layout.empty(before,point):
                        raise InterruptedError("已达到背包数量，但下一格仍有装备，请复核")
                    return "达到背包数量，已确认末行空格"
                if layout.empty(before,point):
                    return "检测到空格，已停止点击，请核对末行和当前筛选"
                # Only the initial selection can be reused. Two frames can appear highlighted during a switch.
                if previous is not None or not layout.selected(before,point):
                    device.click(point)
                time.sleep(delay)
                a = frame()
                for attempt in range(5):
                    time.sleep(.13)
                    b = frame()
                    if difference(a.crop(layout.stats),b.crop(layout.stats)) < 3.5:
                        break
                    a = b
                else:
                    raise InterruptedError("词条区画面不稳定，请增加等待时间或缩小框选范围")
                header, stats = b.crop(layout.title), b.crop(layout.stats)
                same = (previous is not None and difference(previous[1],stats)<1.5
                        and difference(previous[0],header)<1.5)
                repeats = repeats+1 if same else 0
                previous = header,stats
                visited += 1
                emit(dict(source="backpack",page=page+1, point=point, unchanged=same,
                          **layout.read_detail(b,recognize,point)))
                if repeats >= 3:
                    raise InterruptedError("多次点击后详情都未改变，可能已到空格或点击无效，请核对末行")
            next_y += pitch
        if expected is not None and visited>=expected:
            return "已达到背包显示数量"
        if page+1 >= pages:
            return "达到设定的屏数上限，请确认是否还有未扫装备"
        start = (round(x0+(layout.columns//2)*layout.dx),y1)
        end = (start[0],round(y1-max(1,layout.rows-2)*pitch))
        for _ in range(2):
            before = frame().crop(layout.grid)
            device.scroll(start,end)
            time.sleep(max(.7,delay))
            after = frame().crop(layout.grid)
            shift = scroll_shift(before,after,pitch)
            if shift > 3:
                break
        else:
            return "连续两次滚动无变化，可能已到底，请核对末行"
        next_y -= shift
        if next_y < y0-.32*pitch:
            raise InterruptedError("滚动跨度过大，可能遗漏装备，请从上一页继续")


def checkpoint(path, records, message):
    target = Path(path)
    temp = target.with_suffix(".tmp")
    temp.write_text(json.dumps({"format":"yysls-scan-v1","message":message,"items":records},
                               ensure_ascii=False,separators=(",",":")),encoding="utf-8")
    temp.replace(target)
