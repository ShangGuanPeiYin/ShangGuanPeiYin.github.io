"""燕云背包装备扫描助手。仅在当前电脑使用，结果由用户选择导入。"""
from datetime import datetime
from pathlib import Path
import time
import tkinter as tk
from tkinter import messagebox, ttk

from PIL import ImageTk
from rapidocr_onnxruntime import RapidOCR

from capture import Desktop, Mumu, check_stop, init_windows
from inventory import Layout, checkpoint, scan
from mobile import preset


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
            instructions.set("培养页预设 · 请确认绿点仅覆盖右下背包，黄框和蓝框位于右侧详情")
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
        self.status = tk.StringVar(value="先打开装备背包，滚到顶部，选中一件装备让详情可见。")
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
        ttk.Label(panel,text="校准或扫描前有 5 秒切回游戏。PC 请用窗口化并保持无遮挡。\n只在纯装备网格中使用，Esc 停止。请先试扫，核对位置后再全扫。").grid(row=9,columnspan=2,pady=10)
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
        folder_out = Path(__file__).resolve().parent/"logs"/"backpack"/datetime.now().strftime("%Y%m%d-%H%M%S-%f")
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
                if not messagebox.askokcancel("确认操作","将自动点击已标记的装备格。请关闭其他弹窗，确认不会点到操作按钮。\n按下确定后，5 秒内切回背包。"):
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
                if suggested:
                    rows = suggested.rows
                    self.fields[6].delete(0,tk.END)
                    self.fields[6].insert(0,str(rows))
                    args[6] = str(rows)
                self.layout = calibrate(self.root,self.reference,cols,rows,suggested)
                self.calibrated = args[:7]
                self.status.set("校准已完成，请试扫两格。" if self.layout else "校准已取消。")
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
                message = f"第 {record['page']} 屏 · 已扫 {count} 格 · 按 Esc 停止"
                self.status.set(message)
                print(message,flush=True)
                self.root.update()
                if len(items)==1 or len(items)%10==0:
                    checkpoint(out,items,"扫描中断，结果可能不完整")
                if action=="test" and len(items)==2:
                    self.tested = not record["unchanged"] and all(r["stats"] for r in items)
                    raise InterruptedError("试扫结束，请核对两格的标题和词条" if self.tested else
                                           "试扫未通过，详情无变化或未读到词条，请重新校准或延长等待")
            try:
                msg = scan(self.device,self.layout,self.reference,self.ocr,emit,pages,delay)
            except Exception as error:
                if not items:
                    raise
                msg = f"已提前停止 · {error}"
            checkpoint(out,items,msg)
            self.root.deiconify()
            self.status.set(f"{msg}。共 {count} 格。将结果文件依次拖到调律器的批量 OCR 页面。\n{folder_out}")
            sample = "\n".join(" / ".join(x["text"] for x in r["title"]+r["stats"])[:180] for r in items[:2])
            messagebox.showinfo("本机扫描结果",f"{msg}，共 {count} 格。\n当前文件前两格预览\n{sample}\n\n结果已保存到 {folder_out}\n请在批量 OCR 中依次导入 {part+1} 份 JSON。")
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
