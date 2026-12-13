---
title: 调试：在 WSL 上用 GDB 连上板子
description: 让 VS Code 里的 Cortex-Debug 通过 OpenOCD 和 ST-Link 把 Blue Pill 停下来，会下断点、会单步、会在面板里看变量和寄存器，连不上的时候按顺序把 WSL 的 USB 透传、OpenOCD、elf 路径和扩展逐个查过去，串口打印这条备用的眼睛也在这里认个门。
chapter: 1
order: 5
tags:
  - toolchain
  - wsl
difficulty: beginner
---

# 调试：在 WSL 上用 GDB 连上板子

上一页咱们把固件烧了进去，PC13 那盏灯已经照咱们的预期一秒一闪了。可灯只会告诉您程序活着，它说不了程序哪一步算错了、哪个变量当时是什么值。笔者在这一页带您把调试器接上：咱们在 VS Code 里点一下运行，程序就在 `main` 的第一行停住，变量、寄存器、内存随您翻，这就是嵌入式开发里常说的“上帝视角”。

咱们这一线用的组合是三样东西叠起来。GDB 是 GNU 工具链里配套的调试程序，咱们靠它读符号、下断点、单步执行。OpenOCD 是开源的调试服务程序，干的是传话的活、一头接 GDB、另一头接 ST-Link 调试器。最上面的 Cortex-Debug 是 VS Code 的扩展，它把这些包成一个能点按钮的界面。HardFault 怎么从压栈的 PC 反推故障指令，这类深水区咱们不碰。这一页只替您做到一件事：您能在 VS Code 里把程序停在断点上，看到变量和寄存器的值。

## 调试之前，WSL 得看得见 ST-Link

有个前置动作笔者得把它放在开头讲，因为它是 WSL 路线最容易漏的一步。Cortex-Debug 背后跑的是 OpenOCD，而 OpenOCD 要干活就得访问到 ST-Link，可 WSL2 默认看不见 Windows 那一侧的 USB 设备。所以您每次开始调试之前，都得照上一页烧录时的样子，您在 Windows 侧把 ST-Link attach 进来，权限也放好了：

```powershell
# Windows PowerShell(管理员)
usbipd wsl list
usbipd wsl attach --busid <BUSID>
```

您回到 WSL 这边，把模板自带的权限脚本跑一遍，再确认设备真的能看到了：

```bash
# WSL 里
cd /path/to/ST-Forge/project/0_template && ./chmod_usb.sh
lsusb | grep -i ST-LINK   # 确认能看到
```

这一步要是漏了，Cortex-Debug 启动时 OpenOCD 就会报找不到设备的错。走原生 Linux 的朋友在装环境那一页配过 udev 规则，权限是永久放开的，您把 attach 和放权限这两步都跳过就行。还有一条得交代给您：您每次重插 ST-Link 或者重启 WSL，attach 的状态就不保留了，attach 加放权限的动作您都得重来一遍。

## launch.json：调试器靠它找对文件

VS Code 的调试动作由 `.vscode/launch.json` 一份文件指挥。咱们模板里已经带了一份，您打开 `project/0_template/.vscode/launch.json` 就能看到这样的内容：

```json
{
    "version": "0.2.0",
    "configurations": [
        {
            "name": "STM32 Debug",
            "type": "cortex-debug",
            "request": "launch",
            "servertype": "openocd",
            "cwd": "${workspaceRoot}",
            "executable": "build/STM32F1.elf",
            "configFiles": [
                "interface/stlink.cfg",
                "target/stm32f1x.cfg"
            ],
            "runToEntryPoint": "main",
            "svdFile": ""
        }
    ]
}
```

笔者带您把几个字段念一遍。`type` 这一项咱们拿它指定调试扩展，`servertype` 咱们填 `openocd`，咱们让它背后拉起 OpenOCD，`executable` 指向带调试符号的 `.elf` 文件。这里您别指到 `.bin` 上去：`.bin` 是纯二进制，符号在链接的时候只写进了 `.elf`，指到它调试器就找不到变量名了。`configFiles` 咱们喂给 OpenOCD 的两份配置。一份管 ST-Link 这一头的接法，另一份管 STM32F1 那一头的芯片类型。`runToEntryPoint: "main"` 的意思是程序一启动就跑到 `main` 停下等您。

这里笔者诚实交代一笔：模板里 `executable` 原本误写成 `build/STM32Demo.elf`，而 CMake 实际生成的叫 `STM32F1.elf`（这个名字由 `CMakeLists.txt` 里 `project(STM32F1 ...)` 那一行决定），照原样调试您会找不到文件。笔者已经改成了正确的 `build/STM32F1.elf`。往后您要是改了项目名，产物名也就跟着变了，`executable` 这个字段您也得同步改，不然调试器又找不着人了。

`arm-none-eabi-gdb` 和 `openocd` 您在装环境那页就用 apt 装好了，而扩展启动时会自己往 PATH 里找，您不用额外配。

## 启动一次调试会话

前置条件咱们对一遍：工程编译过了、`build/STM32F1.elf` 也生成了，ST-Link 接好、attach 了、权限也放好了，板子的 BOOT0 拨在 0。齐了之后，您在 VS Code 里按 `F5`，或者点左侧的“运行和调试”面板、按上面的播放键，选中 `STM32 Debug` 就行了。

接下来 Cortex-Debug 替您把 OpenOCD 拉起来连芯片，也让 GDB 把 `.elf` 装好了，程序就跑到 `main` 停下来了。您看到 VS Code 底部状态栏出现 `Cortex-Debug: Paused` 的字样、顶部浮出调试工具栏，会话就算起来了。此刻芯片停在 `main` 的第一行，跟主线里[第一次 GDB](../../00-foundations/05-golden-template/08-first-gdb)那页用命令行做到的事是同一件，只是这次不用您敲命令。

## 断点和单步

程序停下来了，接下来您指哪它停哪。您在编辑器里点某一行号左边的空白，点的位置就出现一个红点，红点一打上断点就生效了，程序走到这一行就停下来等您。停下之后几个动作的快捷键笔者列在这里，您照着练两轮就熟：

| 动作 | 快捷键 | 干什么 |
| --- | --- | --- |
| 继续运行 | `F5` | 跑到下一个断点 |
| 单步跳过 | `F10` | 执行当前行，不进函数 |
| 单步进入 | `F11` | 钻进函数内部 |
| 单步返回 | `Shift+F11` | 跑完当前函数回到调用处 |
| 重启 | `Ctrl+Shift+F5` | 重启调试会话 |
| 停止 | `Shift+F5` | 结束调试 |

`F10` 和 `F11` 您要分清：遇上了函数调用，`F10` 执行的时候会把整个函数跑完、停在下一行，`F11` 会钻进函数体里、一行一行地走。笔者的习惯是看 HAL 库内部怎么干活用 `F11`，看自己写的逻辑用 `F10`。断点还能加条件：您右键红点选“Edit Breakpoint”，在里面填上 `i == 100` 这样的表达式，程序就只在第一百轮停下来了。找循环特定轮次的问题时，这一手比按一百次 `F10` 省事多了。

单步为什么能行、处理器的每一步在干什么，这些处理器主线里[单步执行](../../02-processor/01-programming-model/03-single-step)那页从指令的角度给您讲过，感兴趣您可以翻过去对照着看。

## 看变量、看寄存器

程序停下来了，左侧面板就是咱们的眼睛。“变量”区自动列出当前作用域里的局部变量，您按 `F10` 走一步，它们的值就跟着刷新一次。“监视”区让您手动添表达式，`GPIOC->ODR` 这样的外设寄存器能看，按地址直接读内存的写法 `*(uint32_t*)0x20000000` 也行，这一招和主线里[GDB 改一颗灯](../../03-memory/01-memory-map/05-gdb-poke-led)那页玩的是同一个路数。

您把左下角的调用堆栈区往下展开，里头就露出寄存器面板了，`PC`、`SP`、`LR`、`xPSR` 这些核心寄存器咱们能看到它们的现值。它们各自是干什么的，处理器主线里的[寄存器名册](../../02-processor/01-programming-model/04-register-roster)那页给每位都写过小传，而 `xPSR` 单独在[程序状态寄存器](../../02-processor/01-programming-model/05-xpsr-and-thumb)那页展开过。往后您调 HardFault 的时候，要反复用这套面板从压栈的 PC 反推故障指令，那一套取证流程是异常主线里专门的一站，这一页就不抢它的活了。

您想看外设寄存器按分组显示，可以在 `launch.json` 里把 `svdFile` 指向一份 SVD 文件（芯片厂家提供的寄存器描述文件，里头记着每个外设每个寄存器的名字和地址），调试的时候“外设”面板就按外设归类列出来了。

::: details 实验记录（待补）
验证层：真板（咱们手里的开发板，调试器把芯片停下来、读寄存器的读数就行）。
要观察什么：调试器把咱们停在 `main` 之后，咱们在监视区添上 `GPIOC->ODR`，再按 `F10` 走过 `HAL_GPIO_WritePin` 调用的那一步。
预期现象：咱们看到 ODR 的第 13 位变成了 1，因为 PC13 上的板载灯是低电平点亮的，这一下是咱们把灯拉灭。
手册依据：RM0008 的 GPIO 寄存器一节，里头有 ODR 的位定义。
记录：待填的模板，笔者还没在 WSL 线里挂调试器验证过。
:::

## 调试启动失败，怎么查

会话起不来的时候，笔者建议您按下面的顺序查，咱们这个顺序覆盖九成情况，它本身就是按问题最常出在哪排的。

头一个您查的是 WSL 这步：ST-Link attach 了没，`chmod_usb.sh` 跑了没，`lsusb` 里找得到它吗。这一步漏了，您后面就全白搭了，而且它恰恰是最容易忘的。走原生 Linux 的朋友查的就是 udev 规则生效没生效。

第二个要查的是 OpenOCD 本身连不连得上。您绕开 VS Code、直接在终端里跑一遍下面的命令：

```bash
openocd -f interface/stlink.cfg -f target/stm32f1x.cfg
```

连得上的话它会打印出 `Info : STLINK V2J14S0 ...` 这样的识别信息。要是它报了 `LIBUSB_ERROR_ACCESS`，根因是设备的权限没放开，您回到头一步把脚本再跑一遍。

第三个查的是 `.elf`：`build/STM32F1.elf` 生成出来了没，`launch.json` 里 `executable` 的路径对不。还没编译的话您就回上一页 `make`。

最后查的是扩展和工具链：Cortex-Debug 装了没，`arm-none-eabi-gdb` 您敲一下 `--version`，出版本号就算它在 PATH 里了。

还有一个不在启动环节、但很快会遇上的现象值得单独说：断点该停的地方停不下来，或者变量面板里显示的是 `optimized out`。根因通常是编译器开了优化，把代码里某些变量直接优化掉了，调试器也就找不着它了。调试阶段您可以在 `CMakeLists.txt` 里临时把优化级别降到 `-O0 -g3`。编译器为什么敢把读写删掉合并，根子在主线讲[volatile 的根](../../03-memory/03-memory-physics/05-volatile-root)那页正面掰扯过，变量显示 `optimized out` 正是同一件事的另一面，值得您翻过去看一眼。

## 串口打印：另一双眼睛

断点是把程序摁停了看，还有一双眼睛是让程序自己边跑边说话的，它走的是串口的 `printf`。您不用把程序停下来，状态就一段一段地发出来，您想看一段时间内的变化过程时，串口就比断点好使了。

不过它依赖 USART 外设，怎么配置、怎么把 `printf` 接过去，外设主线讲串口的地方会从头教。这一页您只要知道怎么用：配好之后，在 Linux 下用 `minicom`（专门的串口终端程序）或者 `screen`（终端复用工具，咱们也能拿它挂串口）连到 USB-TTL 小板对应的串口设备（`/dev/ttyUSB0` 这类）就能看见输出了，两个都是 `apt` 一条命令装的事。波特率您设成 115200。等您学到串口那章回头用就是，现在您什么都不用装。

咱们走到这儿，编译、烧录、调试就都齐了，您已经能把代码写进芯片、让它跑起来、还能在它跑的时候喊停看现场。内核、寄存器组、内存映射、时钟树这些概念咱们前几页都只是用了一下，还没讲它们的底细，下一页[STM32 基础导览](./06-stm32-basics)给您指路，告诉您每个概念去主线哪一站学。
