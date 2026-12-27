"""燕云背包装备扫描助手。仅在当前电脑使用，结果由用户选择导入。"""
from datetime import datetime
from pathlib import Path
import time
import tkinter as tk
from tkinter import messagebox, ttk

from PIL import ImageTk
from rapidocr_onnxruntime import RapidOCR

from capture import Desktop, Mumu, check_stop, init_windows
from inventory import Layout, checkpoint
from mobile import FILTER_CLOSE, preset, scan_collection


STEPS = ["点左上第一格的中心", "点右下最后一格的中心（完整行列）",
         "点装备标题区左上角", "点标题区右下角（包含部位、武器名和等级）",
         "点首词条区左上角", "点定音右下角（仅框词条及数值）",
         "点背包固定标题或标签左上角", "点该固定标记右下角（避开数量和动态背景）"]


def calibrate(root, image, cols, rows, suggested=None):
    dialog = tk.Toplevel(root)
    dialog.title("在静态预览上标记位置 · 此时不会操作游戏")
    instructions = tk.StringVar()
    ttk.Label(dialog,textvariable=instructions,font=("Microsoft YaHei",12)).pack(pady=8)
    preview = image.copy()
    preview.thumbnail((int(root.winfo_screenwidth()*.89),int(root.winfo_screenheight()*.70)))
    photo = ImageTk.PhotoImage(preview)
    canvas = tk.Canvas(dialog,width=preview.width,height=preview.height,highlightthickness=0)
    canvas.pack()
    canvas.create_image(0,0,anchor="nw",image=photo)
    points = []
    if suggested:
        coords = [suggested.first,suggested.last]
        for box in (suggested.title,suggested.stats,suggested.anchor):
            coords.extend([box[:2],box[2:]])
        points = [(round(x*preview.width/image.width),round(y*preview.height/image.height))
                  for x,y in coords]
    initial = points.copy()
    result = []
    def update():
        canvas.delete("marks")
        instructions.set(f"{len(points)+1}/8  {STEPS[len(points)]}" if len(points)<8 else "核对所有点击位置和框选区域，确认后返回")
        if suggested and points==initial:
            if suggested.worn:
                instructions.set("穿戴＋背包 · 紫点为八个穿戴位，绿点为背包，橙圈仅用于关闭筛选。位置不符请取消。")
                for x,y in suggested.worn:
                    cx,cy = x*preview.width/image.width,y*preview.height/image.height
                    canvas.create_oval(cx-5,cy-5,cx+5,cy+5,fill="#c18aff",outline="white",tags="marks")
                cx,cy = FILTER_CLOSE[0]*preview.width/image.width,FILTER_CLOSE[1]*preview.height/image.height
                canvas.create_oval(cx-8,cy-8,cx+8,cy+8,outline="#ff9b30",width=2,tags="marks")
            else:
                instructions.set("仅扫描背包 · 确认绿点只覆盖下方网格，黄框和蓝框位于右侧详情")
        for x,y in points:
            canvas.create_oval(x-3,y-3,x+3,y+3,outline="white",fill="#de4029",tags="marks")
        if len(points)>=2:
            (x,y),(r,b) = points[:2]
            for col in range(cols):
                for row in range(rows):
                    cx,cy = x+(r-x)*col/(cols-1), y+(b-y)*row/(rows-1)
                    canvas.create_oval(cx-5,cy-5,cx+5,cy+5,outline="#5bffda",width=2,tags="marks")
        for k in range(2,len(points)-1,2):
            canvas.create_rectangle(*points[k],*points[k+1],outline=["#ffe866","#68e8ff","#ff9272"][k//2-1],width=2,tags="marks")
        confirm.config(state="normal" if len(points)==8 else "disabled")
    def click(event):
        if len(points)<8:
            points.append((event.x,event.y))
            update()
    def finish():
        coords = [(round(x*image.width/preview.width),round(y*image.height/preview.height)) for x,y in points]
        try:
            grid = suggested if suggested and points==initial else Layout(
                *coords[:2],cols,rows,*(coords[i]+coords[i+1] for i in (2,4,6)))
            grid.validate(image)
            result.append(grid)
            dialog.destroy()
        except ValueError as error:
            messagebox.showwarning("位置无效",str(error),parent=dialog)
    actions = ttk.Frame(dialog)
    actions.pack(pady=8)
    ttk.Button(actions,text="撤销一点",command=lambda:(points and points.pop(),update())).pack(side="left")
    ttk.Button(actions,text="取消",command=dialog.destroy).pack(side="left",padx=10)
    confirm = ttk.Button(actions,text="确认校准",command=finish)
    confirm.pack(side="left")
    canvas.bind("<Button-1>",click)
    update()
    dialog.grab_set()
    root.wait_window(dialog)
    return result[0] if result else None


class App:
    def __init__(self, root):
        self.root = root
        self.device = self.layout = self.ocr = None
        self.tested = False
        self.status = tk.StringVar(value="请手动打开「培养 → 装备 → 所有部位」，滚到顶部。MuMu 1080p 无需先点开详情。")
        root.title("燕云十六声 · 背包扫描助手")
        panel = ttk.Frame(root,padding=18)
        panel.pack(fill="both",expand=True)
        panel.columnconfigure(1,weight=1)
        self.fields = []
        for i,(label,value) in enumerate([
            ("客户端",["PC 前台窗口","MuMu SDK"]),
            ("PC 窗口标题含","燕云"),("MuMu 安装目录",r"D:\Software 1\mumu\MuMuPlayer"),
            ("MuMu 实例编号","0"),("包名（留空取屏幕 0）",""),
            ("完整列数","6"),("完整行数","3"),("最多扫描屏数","40"),("点击后等待秒数","0.6")]):
            ttk.Label(panel,text=label).grid(row=i,column=0,sticky="w",padx=6,pady=4)
            if isinstance(value,list):
                field = ttk.Combobox(panel,values=value,state="readonly")
                field.current(0)
            else:
                field = ttk.Entry(panel,width=46)
                field.insert(0,value)
            field.grid(row=i,column=1,sticky="ew",pady=4)
            self.fields.append(field)
        ttk.Label(panel,text="校准或扫描前有 5 秒切回游戏。PC 请用窗口化并保持无遮挡。\n仅保存 1 主＋4 副，定音可选。请先核对校准位置，Esc 停止。").grid(row=9,columnspan=2,pady=10)
        bar = ttk.Frame(panel)
        bar.grid(row=10,columnspan=2)
        for text,action in [("① 取图校准","setup"),("② 试扫两格","test"),("③ 扫描背包","all")]:
            ttk.Button(bar,text=text,command=lambda a=action:self.run(a)).pack(side="left",padx=5)
        ttk.Label(panel,textvariable=self.status,wraplength=480).grid(row=11,columnspan=2,sticky="w",pady=14)
        self.running = False
        root.protocol("WM_DELETE_WINDOW",self.close)

    def close(self):
        if not self.running:
            if self.device:
                self.device.close()
            self.root.destroy()

    def run(self, action):
        if self.running:
            return
        self.running = True
        items = []
        root = Path(__file__).resolve().parent
        if root.parent.name=="tools" and (root.parent.parent/".git").exists():
            root = root.parent.parent
        folder_out = root/"logs"/"backpack"/datetime.now().strftime("%Y%m%d-%H%M%S-%f")
        out = folder_out/"scan.json"
        count = part = image_bytes = 0
        try:
            args = [f.get().strip() for f in self.fields]
            mode,title,folder,instance,package,cols,rows,pages,delay = args
            cols,rows,pages,delay = int(cols),int(rows),int(pages),float(delay)
            if not (2<=cols<=20 and 2<=rows<=20 and 1<=pages<=200 and .25<=delay<=5):
                raise ValueError("完整行列数 2–20，屏数 1–200，等待时间 0.25–5 秒")
            if action=="test":
                self.tested = False
            if action!="setup":
                if not self.layout or args[:7]!=self.calibrated:
                    raise ValueError("请先按当前设置取图校准")
                if action=="all" and not self.tested:
                    raise ValueError("请先试扫两格，核对详情是否能正确切换")
                if not self.ocr:
                    self.status.set("正在加载本地识别模型…")
                    self.root.update_idletasks()
                    self.ocr = RapidOCR(intra_op_num_threads=2,inter_op_num_threads=1)
                scope = ("仅读取背包前两格。" if action=="test" else
                         "先读取八个穿戴位，关闭部位筛选后扫描所有部位。" if getattr(self.layout,"worn",()) else
                         "仅扫描已校准的背包网格，不读穿戴区。")
                if not messagebox.askokcancel("确认操作",scope+"请关闭其他弹窗，确认不会点到操作按钮。\n按下确定后，5 秒内切回背包。"):
                    return
            self.root.iconify()
            self.root.update()
            check_stop(starting=True)
            for _ in range(50):
                time.sleep(.1)
                self.root.update()
                check_stop()
            if action=="setup":
                self.layout = None
                self.tested = False
                if self.device:
                    self.device.close()
                self.device = Desktop(title) if mode.startswith("PC") else Mumu(folder,instance,package)
                self.reference = self.device.capture()
                self.root.deiconify()
                suggested = preset(self.reference) if mode.startswith("MuMu") and cols==6 and rows in (3,4,5) else None
                if mode.startswith("MuMu") and self.reference.size==(1920,1080) and not suggested and cols==6:
                    raise ValueError("未确认装备背包，请手动打开「培养 → 装备 → 所有部位」，回到顶部，关闭遮挡后重试。")
                if suggested:
                    rows = suggested.rows
                    self.fields[6].delete(0,tk.END)
                    self.fields[6].insert(0,str(rows))
                    args[6] = str(rows)
                self.layout = calibrate(self.root,self.reference,cols,rows,suggested)
                self.calibrated = args[:7]
                scope = "穿戴＋背包" if getattr(self.layout,"worn",()) else "仅背包"
                self.status.set(f"{scope}校准完成，请试扫两格。" if self.layout else "校准已取消。")
                return
            out.parent.mkdir(parents=True,exist_ok=True)
            def emit(record):
                nonlocal out, image_bytes, count, part
                if len(items)>=500 or image_bytes>=65*1024*1024:
                    checkpoint(out,items,"当前分卷结束，请继续导入下一份文件")
                    part += 1
                    out = folder_out/f"scan-{part+1:03}.json"
                    items.clear()
                    image_bytes = 0
                items.append(record)
                image_bytes += len(record["image"])
                count += 1
                if len(items)==1 or len(items)%10==0:
                    checkpoint(out,items,"扫描中断，结果可能不完整")

            summary = ""
            def progress(visited,retained):
                nonlocal summary
                skipped = sum(visited.values())-sum(retained.values())
                summary = (f"穿戴保留 {retained['equipped']}/{visited['equipped']} · "
                           f"背包保留 {retained['backpack']}/{visited['backpack']} · 跳过 {skipped} 件")
                self.status.set(summary+" · Esc 停止")
                print(summary,flush=True)
                self.root.update()
            try:
                msg = scan_collection(self.device,self.layout,self.reference,self.ocr,emit,progress,
                                      pages,delay,trial=action=="test")
                self.tested = action=="test"
            except Exception as error:
                self.tested = False
                if not items:
                    raise
                msg = f"已提前停止 · {error}"
            msg = summary+"。"+msg
            self.root.deiconify()
            if not count:
                self.status.set(msg+"。没有确认满五条的装备，未写入文件。")
                return
            checkpoint(out,items,msg)
            self.status.set(f"{msg}。共保存 {count} 件。\n{folder_out}")
            sample = "\n".join(" / ".join(x["text"] for x in r["title"]+r["stats"])[:180] for r in items[:2])
            messagebox.showinfo("本机扫描结果",f"{msg}，共保存 {count} 件。\n当前文件前两格预览\n{sample}\n\n结果已保存到 {folder_out}\n请在批量 OCR 中依次导入 {part+1} 份 JSON。")
            import os
            os.startfile(str(out.parent))
        except Exception as error:
            self.root.deiconify()
            messagebox.showerror("任务已停止",str(error))
        finally:
            self.root.deiconify()
            self.running = False


if __name__=="__main__":
    init_windows()
    window = tk.Tk()
    App(window)
    window.mainloop()
