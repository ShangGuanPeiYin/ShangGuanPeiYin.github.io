"""Read one MuMu frame locally. No clicks, touch gestures, or browser writes."""
import argparse
from datetime import datetime
import json
from pathlib import Path

from capture import Mumu, init_windows
from mobile import has_card, preset


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--root", required=True, help="MuMuPlayer installation directory")
    parser.add_argument("--instance", type=int, default=0)
    parser.add_argument("--package", default="")
    root = Path(__file__).resolve().parent
    if root.parent.name=="tools" and (root.parent.parent/".git").exists():
        root = root.parent.parent
    parser.add_argument("--logs", type=Path, default=root/"logs")
    args = parser.parse_args()
    init_windows()
    client = Mumu(args.root,args.instance,args.package)
    try:
        frame = client.capture()
    finally:
        client.close()
    layout = preset(frame)
    report = dict(size=frame.size, screen=client.screen, instance=args.instance,
                  comparison=has_card(frame,True), detail=has_card(frame),
                  wornSlots=len(layout.worn) if layout else 0,
                  preset=vars(layout) if layout else None)
    folder = args.logs/"tiaolv-mumu"/datetime.now().strftime("%Y%m%d-%H%M%S-%f")
    folder.mkdir(parents=True)
    frame.save(folder/"frame.png")
    log = json.dumps(report,ensure_ascii=False,indent=2)
    (folder/"probe.json").write_text(log,encoding="utf-8")
    print(folder,log,sep="\n")


if __name__=="__main__":
    main()
