---
title: "编译与烧录：在 Windows 上把固件写进 Blue Pill"
description: "在 Windows 上配置并编译模板工程，认清从源文件到 .bin 的每一步，再用 OpenOCD 经 ST-Link 把固件写进 Blue Pill，看着板载灯闪起来，顺带把烧录失败最常见的几处错误排一遍。"
chapter: 1
order: 4
tags:
  - toolchain
  - windows
difficulty: beginner
---

# 编译与烧录：在 Windows 上把固件写进 Blue Pill

上一页[代码走读导览](./03-code-walkthrough)带您把 `main.c` 的每一行都过了一遍，代码您读懂了，可它现在还只是仓库里的一段文本。这一页咱们回答一个手上的问题，咱们怎么把这段文本，变成芯片里真的在跑起来的程序。咱们分两步走，第一步咱们把工程编译出固件，接着咱们拿 OpenOCD（[把工具备齐](./01-environment-setup)那一页装好的烧录和调试工具，一头连着咱们的电脑，另一头连着咱们手里的板子），经 ST-Link 把固件写进咱们的板子。您走完这一页，就会看见板载的 PC13 那盏灯替您亮起来，灯亮了，就说明您写的代码真的在硬件上跑起来了，笔者至今记得自己头一次看到它闪的样子。

## 从源码到芯片，中间发生了什么

咱们动手之前，笔者把整条链路摆出来给您看，后面咱们做的每一步都在整条链上：

```
.c/.s 源文件 → 预处理 → 编译 → 汇编 → .o 目标文件 → 链接 → .elf → objcopy → .bin → 烧进 Flash
```

咱们顺着链把每个词认一遍。源文件头一段经过的是预处理（展开宏、处理 `#include`），接着它被编译成了汇编语言，汇编器再把译好的汇编变成 `.o` 目标文件。链接器把这些 `.o` 按链接脚本 `STM32F103C8TX_FLASH.ld`（它替咱们分内存）摆进芯片的内存布局，产出 `.elf` 文件（带调试信息、地址都排好了的完整固件）。最后 `objcopy` 把 `.elf` 里要进 Flash 的部分剥成纯二进制的 `.bin`，烧录器把它写进芯片的 Flash。`CMakeLists.txt` 里那个 `POST_BUILD` 的 `add_custom_command`，干的就是 `objcopy` 这一步外加打印体积，细节黄金模板一章的 [CMakeLists 一页](../../00-foundations/05-golden-template/02-cmakelists)替您逐行讲过，咱们这里不重复。

## 编译：配置一次，然后 make

咱们进模板目录，咱们建一个装产物的 `build/` 子目录，咱们就在它里面配置并编译。这里有一条 Windows 上的纪律，[把工具备齐](./01-environment-setup)那一页撂过话了，笔者再叮嘱您一遍：`cmake` 命令必须带 `-G "MinGW Makefiles"`。因为 CMake 在 Windows 上默认挑的是 Visual Studio 生成器，咱们不带 `-G`，它就生成 `.sln` 那套 VS 的工程文件，`make` 根本用不了。咱们跑下面四条命令：

```cmd
cd project\0_template
mkdir build && cd build
cmake -G "MinGW Makefiles" ..
make
```

`cmake` 这一步干的事叫“配置”，它检测的是编译器，解析的是 `CMakeLists.txt`，生成给 `make` 用的 `Makefile`，外加一份 `compile_commands.json`（编辑器插件靠它知道每个文件按什么参数编译，您暂时不用管它）。您看到它末尾打出 `-- Generating done` 和 `-- Build files have been written to: .../build`，配置就过了。接着 `make` 才是真正的编译，它会一路打印编译每个 `.c`、链接出 `.elf`、生成 `.bin` 的过程，末尾停在这么几行：

```output
[ 94%] Linking C executable STM32F1.elf
Generating STM32F1.bin
   text    data     bss     dec     hex filename
   ...      ...     ...     ...     ... STM32F1.elf
[100%] Built target STM32F1.elf
```

末尾那行 `text data bss dec hex` 是 `arm-none-eabi-size` 给咱们打的内存体检表（text 是进 Flash 的代码和常量，data 和 bss 是占 RAM 的部分），各列的含义黄金模板一章的[编译链路一页](../../00-foundations/05-golden-template/06-build-chain)已经替您认过。您看到 `[100%] Built target`，编译就成了。

改了源码之后，您直接再跑 `make` 就行，CMake 做的是增量编译，它只重编咱们动过的文件，不用您每次重新配置。要是哪次您改了 `CMakeLists.txt` 本身（比如加了编译选项），`make` 会自己感知到咱们这次的改动，它重新跑一遍配置就好了，一般也劳不着您手动敲 `cmake`。但万一配置出了怪问题，最干净的办法是您把整个 `build/` 删掉从头来，因为缓存的旧配置有时候会顽固地留着。

## 烧录：把 .bin 写进 Flash

编译出了 `.bin`，接下来咱们靠 OpenOCD 通过 ST-Link 把它写进芯片。动手之前咱们把接线确认一遍：SWDIO、SWCLK、GND 三线照名字对名字接好，Blue Pill 的 **BOOT0 跳线拨到 0**（让芯片从 Flash 启动，而不是进它自带的串口 bootloader），咱们给板子供上电。接线要对的引脚、BOOT0 跳线的几种摆法，还有官方版和克隆版 ST-Link 怎么分，本章末尾的[硬件准备](./07-hardware-appendix)一页都用表摆好了，咱们这里不再重复。

模板把烧录命令包成了 `make flash` 这个目标，咱们在 `build/` 目录里直接跑：

```cmd
make flash
```

它展开之后是咱们要跑的整条 OpenOCD 命令，咱们看一眼它到底干了什么：

```cmd
openocd -f interface/stlink.cfg -f target/stm32f1x.cfg -c "program STM32F1.bin verify reset exit 0x08000000"
```

咱们把整条命令拆给您看。`-f interface/stlink.cfg` 告诉 OpenOCD 咱们用的调试器是 ST-Link，`-f target/stm32f1x.cfg` 告诉它的是目标芯片归 STM32F1 系列。`program STM32F1.bin verify reset exit 0x08000000` 这一串命令干的是四个动作，它把 `STM32F1.bin` 写进 `0x08000000`（这颗芯片 Flash 的起始地址），写完了它校验一遍，接着它把芯片复位了，然后就退出了。烧录成功时您会看到这么几行：

```output
Info : STLINK V2J14S0 (API v2) VID:PID 0483:3748
Info : Target voltage: 3.2V
** Programming Started **
** Programming Finished **
** Verify Started **
** Verified OK **
```

您看到 `** Verified OK **`，固件就稳稳写进去了，板子会自动复位开始跑咱们的程序，PC13 那盏灯该开始一秒一闪了。这一刻是整条环境线的验收点，所以笔者在这儿留了实验记录的槽位，您烧完顺手把现象记下来：

::: details 实验记录（待补）
验证层：真板（咱们手里的 Blue Pill，咱们接好 ST-Link 之后看板载 LED）。
要观察什么：`make flash` 打出 `** Verified OK **` 之后，咱们盯着 PC13 那盏灯看它的节奏。
预期现象：咱们应该看到灯一秒一亮、一秒一灭地闪，对应 `main.c` 里那个一秒翻转一次的延时循环。
手册依据：RM0008 的 5.1.2 节写了 PC13 到 PC15 用作输出时速度限制 2 MHz、负载最多 30 pF，还不许咱们把引脚当电流源去驱动 LED，所以板载灯接成 PC13 拉低、电流流入引脚的亮法。LED 具体怎么接的来自板子自己的原理图，ST 的文档里没有这块克隆板的电路图。
记录：待填的模板，咱们还没在开发板上验证过。
:::

哪天您想把芯片完全擦干净，模板还包了一个 `make erase`，它背后的原理是 OpenOCD 的 `stm32f1x mass_erase` 命令，整片 Flash 就被它一次清掉了。擦完之后您再 `make flash` 烧一遍，就能把程序补回来了。

## 烧录失败，最常栽在哪几处

烧录这一步是新手出错的高发区，笔者把自己见过次数最多的几处错误连原因一起摆出来，您照着排错的顺序读：头一步咱们查线，接着咱们查驱动，然后咱们查芯片的状态，最后您查自己在哪个目录里敲的命令。

头一处最气人也最隐蔽：USB 线是充电线而不是数据线。有些 Micro-USB 线里只接了两根电源线，ST-Link 插上去咱们根本没有数据通路，OpenOCD 连设备的影子都找不到。您换一根确认能传数据的线，问题立刻就消失了，笔者在这根线上浪费过一个下午，希望您别重复。

第二处是 Windows 没认出咱们的 ST-Link，咱们看到的报错是 `Error: libusb_open() failed with LIBUSB_ERROR_NOT_FOUND` 或者 `no device found`。咱们回到[把工具备齐](./01-environment-setup)那一页的驱动部分：官方的 ST-Link 装 STSW-LINK009 驱动，克隆版咱们拿 Zadig 换成 WinUSB。您打开设备管理器，ST-Link 那一项要是顶着黄色的感叹号，那就是驱动没到位了。

第三处是芯片不在 OpenOCD 预期的状态，咱们看到的报错是 `Error: target not halted` 或 `flash programming failed`。常见的原因咱们数出来有两个，一个是您忘了把 BOOT0 跳线拨到 0，另一个是上一次烧的程序把 SWD 引脚占用了。您检查 BOOT0，还不行的话就降低 SWD 的时钟试试，办法是在 OpenOCD 的配置里加一条 `adapter speed 1000`。

第四处最容易了，您看到的报错是找不到 `STM32F1.bin`。多半是您没在 `build/` 目录里跑 `make flash`，因为它依赖当前目录下的 `.bin` 文件，您得 `cd build` 之后再跑。

## 命令速查

| 干什么 | 命令 |
| --- | --- |
| 配置（Windows 必带 -G） | `cmake -G "MinGW Makefiles" ..` |
| 编译 | `make` |
| 增量重编 | 改完源码直接 `make` |
| 完全重来 | 删掉 `build/` 重新配置编译 |
| 烧录 | `make flash` |
| 擦除 | `make erase` |
| 看 Flash/RAM 占用 | `arm-none-eabi-size --format=berkeley build/STM32F1.elf` |

固件烧进去了、灯也闪了，不过咱们心里得有数，程序跑起来了不等于程序跑对了。下一页[调试](./05-debugging)带您用 GDB 连到板子上，在程序跑的半道把它停下来，您看变量、您看寄存器、您再单步往前走一段。
