"""培养 → 装备. 1280 × 592 recording and 1920 × 1080 MuMu profiles."""
import re
import time

import cv2
import numpy as np

from inventory import Layout, difference, gray, has_full_affixes, read_lines, scan, thumbnail


def project(size, coords):
    width, height = size
    return tuple(round(width+(v-1280)*height/592) if i%2 == 0 else round(v*height/592)
                 for i,v in enumerate(coords))


def region(image, box):
    if image.size == (1920,1080):
        # The desktop emulator uses a taller viewport, with two fixed-width cards.
        return image.crop(tuple(round(v*1.48 if i%2==0 else v*1.46+12)
                                for i,v in enumerate(box)))
    return image.crop(project(image.size,box))


def has_card(image, left=False):
    x = 173 if left else 477
    paper = gray(region(image,(x,205,x+273,377)))
    heading = gray(region(image,(x,26,x+124,98)))
    return bool(paper.mean()>184 and heading.mean()<118 and heading.std()>12)


# Two weapons, helmet, chest, ring, pendant, legs, wrists. Bow and tool are not gear slots.
WORN = tuple((x,y) for y in (272,369) for x in (1299,1398,1533,1631))
FILTER_CLOSE = (1783,450)
COUNT_BOX = (1418,430,1653,470)


def filter_visible(image):
    patch = gray(image.crop((1772,439,1794,461)))
    return bool(min(np.diag(patch).mean(),np.diag(patch[:,::-1]).mean()) > patch.mean()+39)


def worn_grid(image):
    for x,y in WORN:
        edge = gray(image.crop((x-30,y+34,x+30,y+43)))
        gap = gray(image.crop((x-30,y+44,x+30,y+49)))
        if edge.mean(1).max()-gap.mean()<35:
            return False
    return True


def preset(image):
    """Offer a preview only for the six-column grid when aligned to full rows."""
    if image.size == (1920,1080):
        fifth = gray(image.crop((1268,937,1328,944))).mean(1).max()
        rows = 5 if fifth-gray(image.crop((1268,947,1328,951))).mean()>35 else 4
        layout = MobileLayout((1298,528),(1767,903 if rows==5 else 810),6,rows,(686,48,1129,302),
                              (686,354,1129,667),(1261,27,1391,76))
        # A closed detail panel is a valid starting point only on the full gear page.
        if not filter_visible(image) and worn_grid(image) and gray(image.crop(COUNT_BOX)).std()>10:
            layout.worn = WORN
        elif not has_card(image) or not has_card(image,True):
            return None
        tail = False
        for y in (528,622,716,810,903)[:rows]:
            for x in (1298,1392,1486,1580,1673,1767):
                tile = gray(image.crop((x-33,y-33,x+33,y+33)))
                if tile.std()<10 and (layout.worn or y==layout.last[1]):
                    if (x,y)==layout.first:
                        return None
                    tail = True
                    continue
                if tail:
                    return None
                edge = gray(image.crop((x-30,y+34,x+30,y+42)))
                gap = gray(image.crop((x-30,y+43,x+30,y+48)))
                if edge.mean(1).max()-gap.mean()<35:
                    return None
        try:
            layout.validate(image)
        except ValueError:
            return None
        return layout
    if image.height<450 or image.width/image.height<1.6:
        return None
    # Confirm the bottom edges of each of the six tiles, not just a bright area.
    for y in (378,442,505):
        for col in range(6):
            x = 879+63*col
            edge = gray(region(image,(x-19,y-2,x+19,y+2)))
            gap = gray(region(image,(x-19,y+5,x+19,y+8)))
            if edge.mean()-gap.mean()<35:
                return None
    def box(coords):
        return project(image.size,coords)
    layout = MobileLayout(box((879,354)),box((1194,482)),6,3,
                          box((469,25,762,202)),box((469,230,762,439)),box((851,7,943,46)))
    try:
        layout.validate(image)
    except ValueError:
        return None
    return layout


class MobileLayout(Layout):
    # A partial bottom row cannot show all four edges of the selection.
    bottom_margin = .035
    worn = ()

    def empty(self, frame, point):
        if self.rows not in (4,5):
            return False
        x,y = point
        return gray(frame.crop((x-33,y-33,x+33,y+33))).std()<10

    def check_page(self, frame, reference):
        if self.worn and (filter_visible(frame) or not worn_grid(frame) or
                difference(frame.crop(COUNT_BOX),reference.crop(COUNT_BOX))>8):
            raise InterruptedError("所有部位筛选、数量或穿戴区发生变化，已停止")
        if not has_card(frame) or not has_card(frame, True):
            raise InterruptedError("培养页双栏详情已消失，停止触控")

    def selected(self, frame, point):
        # Tapping an already selected cell can close the comparison.
        if not has_card(frame) or not has_card(frame,True):
            return False
        return self.highlighted(frame,point)

    def highlighted(self, frame, point):
        x,y = point
        radius = round(self.dy*.49)
        ring = gray(frame.crop((x-radius,y-radius,x+radius+1,y+radius+1)))
        width = max(5,round(self.dy*.11))
        return all(strip.mean(1).max()>140 for strip in
                   [ring[:width],ring[-width:],ring.T[:width],ring.T[-width:]])

    def read_detail(self, image, recognize, point):
        if not self.selected(image,point):
            raise InterruptedError("未确认目标格选中框或双栏对比，请核对背包位置和等待时间")
        return read_card(image,recognize)


def read_card(image, recognize):
    # Each crop is a single line. Separating labels from numbers prevents joins
    # with recommendation icons, set bonuses, and the base attack range.
    armor = (gray(region(image,(480,229,494,243)))<160).mean()>.10
    base = 274 if armor else 251
    if (gray(region(image,(478,base-7,494,base+13)))<170).mean()>.11:
        base += 30  # cooldown banner
    rows = [base+round(24.2*i) for i in range(6)]
    boxes = [(476,64,621,93),(628,168,760,200)]
    boxes += [(493,y-11,696,y+12) for y in rows]
    boxes += [(695,y-10,756,y+11) for y in rows]
    # A narrow crop avoids hallucinations after single-character attributes.
    for i,y in enumerate(rows):
        if (gray(region(image,(521,y-8,617,y+8)))<180).mean()<.01:
            boxes[i+2] = (493,y-10,570,y+11)
    crops = [np.asarray(region(image,box).convert('RGB'))[:,:,::-1].copy() for box in boxes]
    if image.size == (1920,1080):
        # Exclude pale background lettering after short affixes without a 荐 tag.
        for i,crop in enumerate(crops[2:8],2):
            # The grey recommendation badge can be read as a leading "1" in a value.
            badge = (np.ptp(crop,axis=2)<10) & (crop[:,:,1]<152)
            columns = np.flatnonzero(badge.mean(axis=0)>.45)
            if columns.size>=12 and columns[0]>=25:
                crop = crop[:,:columns[0]]
            ink = np.flatnonzero((cv2.cvtColor(crop,cv2.COLOR_BGR2GRAY)<175).any(axis=0))
            if ink.size:
                crops[i] = crop[:,:max(65,ink[-1]+10)].copy()
        for i,crop in enumerate(crops[8:],8):
            ink = np.flatnonzero((cv2.cvtColor(crop,cv2.COLOR_BGR2GRAY)<177).any(axis=0))
            if ink.size:
                crops[i] = crop[:,max(0,ink[0]-6):].copy()
    results, _ = recognize.text_rec(crops)
    (kind,k_score),(grade,g_score) = results[:2]
    kind = re.sub('^冠[胃青宵育]?$','冠胄',kind).replace('腔甲','胫甲')
    if image.size == (1920,1080):
        kind = re.sub(r"^月?腕甲電?$", "腕甲", kind).removesuffix("電")
        grade = re.sub(r"^[^0-9已未需可承]*(?=承音|[0-9]{2,3}阶)", "", grade)
    title = [dict(text=kind,confidence=float(k_score))]
    grade = re.sub(r'(\d{2,3})价',r'\1阶',grade)
    if gray(region(image,boxes[1])).mean()>195 and re.search(r'\d{2,3}阶',grade):
        title.append(dict(text=re.sub(r'(?<![已未可需])承音', '已承音', grade),confidence=float(g_score)))
    # A coloured lower edge is a hint only. Never preselect an inferred quality.
    r,g,b = np.asarray(region(image,(712,151,758,160))).mean((0,1))
    if r>b+25 and g>b+14:
        title.append(dict(text='金装（按底色推测）', confidence=.8))
    elif b>g+18 and (r>g+8 or (image.size==(1920,1080) and b>r+20 and r>g)):
        title.append(dict(text='紫装（按底色推测）', confidence=.8))

    stats = []
    fallback = None
    for i,((label,a),(value,b)) in enumerate(zip(results[2:8],results[8:])):
        if image.size==(1920,1080) and i and crops[8+i].min()>145 and not re.search(r'\d',value):
            break  # no numeric affix below a partially tuned piece
        if '套装' in label or '件套' in label:
            break
        if i and not label and not value:
            break
        label = label.split('荐')[0].strip()
        if label == '勒':
            label,a = '劲',.7
        label = re.sub(r'^[【\[]?.?转[|1】\]]', '[转]', label)
        value = re.sub(r'(?<=\d)[:：](?=\d)', '.',value.strip().lstrip('荐'))
        if re.fullmatch(r'—\d+\.\d',value):
            value,b = value[1:],.7
        if re.fullmatch(r'\d{3,4}',value) and '气血' not in label:
            # Only restore a decimal if a second recognition sees it, with the same digits.
            y = rows[i]
            sample = np.asarray(region(image,(699,y-12,758,y+13)))[:,:,::-1]
            enlarged = cv2.resize(sample,None,fx=2,fy=2,interpolation=cv2.INTER_CUBIC)
            alt = recognize.text_rec([enlarged])[0][0][0].strip()
            if re.fullmatch(r'\d+\.\d',alt) and alt.replace('.','')==value:
                value,b = alt,.7
            else:
                if fallback is None:
                    fallback = read_lines(recognize,region(image,(484,231,760,444)))
                matches = [m[1] for line in fallback if line['text'].startswith(label)
                           if (m:=re.search(r'(\d+\.\d)$',line['text'])) and m[1].replace('.','')==value]
                if len(matches)==1:
                    value,b = matches[0],.7
        stats.append(dict(text=label+" "+value,confidence=round(float(min(a,b)),3)))
    return dict(title=title,stats=stats,image=thumbnail(region(image,(469,23,762,202)),
                                                      region(image,(469,230,762,441))))

def _words(frame, recognize, boxes):
    crops = [np.asarray(frame.crop(box))[:,:,::-1].copy() for box in boxes]
    return [re.sub(r'\s+', '', word) for word,score in recognize.text_rec(crops)[0] if score>.7]


def _bag_count(frame, recognize):
    words = _words(frame,recognize,[(1250,18,1400,85),(1400,165,1465,211),COUNT_BOX])
    if len(words)==3 and words[:2]==['培养','装备']:
        match = re.fullmatch(r'所有部位(\d+)/(\d+)',words[2])
        if match and 0<int(match[1])<=int(match[2]):
            return int(match[1])
    raise InterruptedError("请手动打开培养 → 装备 → 所有部位，滚至顶部并关闭弹窗")


def prepare_collection(device, layout, reference, recognize, emit, delay, trial):
    """Read equipped items once, then restore the unfiltered bag before scrolling."""
    layout.validate(reference)
    expected = _bag_count(reference,recognize)
    visible = sum(not layout.empty(reference,(round(layout.first[0]+layout.dx*c),round(layout.first[1]+layout.dy*r)))
                  for r in range(layout.rows) for c in range(layout.columns))
    if visible!=min(expected,layout.rows*layout.columns):
        raise InterruptedError("首屏装备数量不符，请确认背包已回到顶部")
    wait = max(.45,delay)

    def capture():
        image = device.capture()
        if (image.size!=reference.size or not worn_grid(image) or
                difference(image.crop(layout.anchor),reference.crop(layout.anchor))>17 or
                difference(image.crop((1250,225,1669,414)),reference.crop((1250,225,1669,414)))>12):
            raise InterruptedError("穿戴区或培养页定位改变，已停止")
        return image

    def bag():
        image = capture()
        if (filter_visible(image) or difference(image.crop(COUNT_BOX),reference.crop(COUNT_BOX))>8 or
                difference(image.crop(layout.grid),reference.crop(layout.grid))>13):
            raise InterruptedError("所有部位列表与校准时不同，已停止")
        return image

    def equipped(point):
        image = capture()
        if (not has_card(image) or has_card(image,True) or not filter_visible(image)
                or not layout.highlighted(image,point)):
            raise InterruptedError("未确认穿戴格选中框、单栏详情和部位筛选，已停止")
        return image

    if not trial:
        previous = None
        for point in layout.worn:
            if previous is None:
                bag()
            else:
                equipped(previous)
            device.click(point)
            time.sleep(wait)
            first = equipped(point)
            time.sleep(.13)
            frame = equipped(point)
            if (difference(first.crop(layout.stats),frame.crop(layout.stats))>=3.5 or
                    '装备中' not in ''.join(_words(frame,recognize,[(688,19,795,48)]))):
                raise InterruptedError("未确认稳定的装备中详情，已停止")
            emit(dict(source='equipped',page=1,point=point,unchanged=False,**read_card(frame,recognize)))
            previous = point
        # The first tap dismisses the single card. Only tap again if the filter X remains.
        equipped(previous)
        device.click(FILTER_CLOSE)
        time.sleep(wait)
        frame = capture()
        if has_card(frame) or has_card(frame,True):
            raise InterruptedError("穿戴详情未关闭，已停止")
        if filter_visible(frame):
            device.click(FILTER_CLOSE)
        # The list rebuilds row by row after removing a slot filter.
        time.sleep(max(1.35,wait))
    frame = bag()
    if not layout.selected(frame,layout.first):
        if layout.empty(frame,layout.first):
            raise InterruptedError("背包首格为空，已停止")
        device.click(layout.first)
        time.sleep(wait)
        frame = bag()
    if not layout.selected(frame,layout.first):
        raise InterruptedError("未能打开背包首格双栏，已停止")
    return frame,expected


def scan_collection(device, layout, reference, recognize, save, progress, pages=40, delay=.55, trial=False):
    visited = {"equipped":0,"backpack":0}
    retained = dict.fromkeys(visited,0)
    readable = True
    def emit(record):
        nonlocal readable
        source = record["source"]
        visited[source] += 1
        record["sourceIndex"] = visited[source]
        if has_full_affixes(record):
            retained[source] += 1
            save(record)
        readable = readable and bool(record["stats"]) and not record["unchanged"]
        progress(visited,retained)
        if trial and visited["backpack"]==2:
            if not readable:
                raise InterruptedError("试扫未通过，详情无变化或没有读到词条")
            raise TrialDone

    expected = None
    if getattr(layout,"worn",()):
        reference,expected = prepare_collection(device,layout,reference,recognize,emit,delay,trial)
    try:
        message = scan(device,layout,reference,recognize,emit,pages,delay,expected)
    except TrialDone:
        return "试扫结束，请对照两格的实际详情"
    if trial:
        if expected==1 and visited["backpack"]==1 and readable:
            return "背包仅有一件，试扫结束"
        raise InterruptedError("未完成两格试扫，请检查背包")
    if expected is not None and visited["backpack"]!=expected:
        raise InterruptedError(f"{message}，仅检查背包 {visited['backpack']}/{expected} 件")
    return message


class TrialDone(Exception):
    """Both trial cells were read, even if neither had five affixes."""
