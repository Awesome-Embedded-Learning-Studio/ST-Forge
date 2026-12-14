---
title: 编译链路
description: cmake 配置阶段生成了哪几样文件，make 那一遍把六十二个编译单元编成了什么，固件尺寸表逐列怎么读，段表里 .data 的两个地址，以及 map 文件把 data 段里的住户一个个认过去。
chapter: 0
order: 6
tags:
  - blue-pill
  - toolchain
difficulty: beginner
---

# 编译链路

操作命令您在环境篇都练过了，这一页咱们不教怎么敲命令，咱们把两条命令背后各干了什么看明白：`cmake` 生成的一堆文件各管什么，`make` 跑的一遍把六十二个源文件变成了什么。看完您还能顺手把前面留的两处指向都落到实处：[CMakeLists 那一页](./02-cmakelists)说过 `-ffunction-sections` 加 `--gc-sections` 是给清理工做的准备，这一页就拿真数字算给您看清理工省下了多少。[链接脚本那一页](./03-linker-script)在纸面上读过的双地址，咱们也能在这一页的段表里见到编译器的落实。这一页的东西全部在开发电脑上就能跑，咱们不用把板子接起来就能验，下面贴的都是笔者本机真跑的输出。

## cmake 那一步：一个 .c 都还没编

咱们把 build 目录删干净，重新跑一遍配置的命令：

```console
$ rm -rf build
$ cmake -B build
-- The C compiler identification is GNU 16.2.0
-- The ASM compiler identification is GNU
-- Found assembler: /usr/sbin/arm-none-eabi-gcc
-- Detecting C compiler ABI info
-- Detecting C compiler ABI info - done
-- Check for working C compiler: /usr/sbin/arm-none-eabi-gcc - skipped
-- Detecting C compile features
-- Detecting C compile features - done
-- Configuring done (0.2s)
-- Generating done (0.0s)
-- Build files have been written to: /home/charliechen/ST-Forge/project/0_template/build
```

这一步的名字叫配置，咱们连一个 `.c` 都还没编。CMake 干的是检测交叉编译器的活，咱们照着输出把它的动作分成几段看。头三行认出的是 GCC 和汇编器，中间几行是 CMake 拿小程序试编译器的动作，编译试过了就够，运行就不试了，因为编出来的程序在咱们电脑上根本跑不起来。再往下它解析 CMakeLists 里咱们写好的指令，最后生成 make 要用的东西。生成的都是什么，咱们列出来认：

| 文件 | 干什么 |
| --- | --- |
| Makefile | 168 KB，make 照它干活 |
| CMakeCache.txt | 配置结果缓存，记录每个选项与路径 |
| compile_commands.json | 70 KB，每个源文件按什么参数编 |

目录里还有 cmake_install.cmake 和 CMakeFiles/ 的工作区，咱们日常用不上它们。表里值得单独认识的是 `compile_commands.json`，它把六十二个源文件各自的完整编译命令记成了一张表。VS Code 的 clangd 靠它才知道头文件从哪找、宏怎么定义，咱们写代码时的跳转和补全全靠它喂。哪天您发现编辑器的跳转忽然失灵了，就回头看看刚删掉的 build 目录是不是还没重新配置，因为咱们靠的表就是配置那一步生出来的。

## make 那一遍：六十二个编译单元编进来，Flash 只吃掉 3024 字节

接下来上场的就是 make 了，咱们跑 `cmake --build build`，它等价于进 build 目录敲 make 的老办法：

```console
$ cmake --build build
[  1%] Building C object CMakeFiles/STM32F1.elf.dir/main.c.obj
[  3%] Building C object CMakeFiles/STM32F1.elf.dir/firmware/system.c.obj
[  4%] Building C object CMakeFiles/STM32F1.elf.dir/home/charliechen/ST-Forge/third_party/STM32CubeF1/Drivers/CMSIS/Device/ST/STM32F1xx/Source/Templates/system_stm32f1xx.c.obj
[  6%] Building ASM object CMakeFiles/STM32F1.elf.dir/home/charliechen/ST-Forge/third_party/STM32CubeF1/Drivers/CMSIS/Device/ST/STM32F1xx/Source/Templates/gcc/startup_stm32f103xb.s.obj
...（省略五十八个 HAL 源文件的 Building 行，从 7% 一路排到 98%，中间还夹着两组从 stderr 漏出的 unused parameter 警告，同样逐字略去）...
[100%] Linking C executable STM32F1.elf
Generating STM32F1.bin
   text	   data	    bss	    dec	    hex	filename
   3012	     12	      4	   3028	    bd4	/home/charliechen/ST-Forge/project/0_template/build/STM32F1.elf
[100%] Built target STM32F1.elf
```

咱们对个数：开头四个对象正是 CMakeLists 里明写的那四样源文件，然后是 HAL 的五十八个，咱们凑出来的一共是六十二个编译单元。它们各编各的，最后链接出的就是 ELF，objcopy 帮咱们剥出 `.bin`，末尾的尺寸表也是链接这一步顺带打印的。

五十八个 HAL 源文件全都编了进来，Flash 里被吃掉的却只有 3024 字节。咱们把这个数算给您看：text 的 3012 加 data 的 12，加出来的总数是 3024，它也是 `.bin` 在磁盘上的精确大小，占 64 KB Flash 的 4.6%。剩下的五十七份去向，功劳记在三个选项的配合上：`-ffunction-sections -fdata-sections` 让每个函数、每个数据各占一段，链接器拿着 `--gc-sections` 顺着引用关系把没人引用的段全扔了，`-flto` 再在链接的时候做一轮跨文件优化。咱们在 CMakeLists 那一页认过的清理工，干的就是这一票活。

尺寸表的每一列进哪块内存，咱们逐列认过去：

| 列 | 本工程的值 | 进哪块内存 |
| --- | --- | --- |
| text | 3012 | Flash（代码加只读数据） |
| data | 12 | 两头都占：初值在 Flash，运行在 SRAM |
| bss | 4 | 只占 SRAM |

dec 和 hex 两列是前面三列的总和，只是换成了十进制和十六进制两种写法，咱们不用专门记它们。真正值得多看一眼的是 data 那列，它写着 12 却是唯一两头占的：初值的正本得在 Flash 里存一份，这正是 12 字节的来路，变量运行的时候又得住进 SRAM。为什么非要两头占，[链接脚本那一页](./03-linker-script)讲过的物理约束就是答案，Flash 断电了内容还在，写起来就是慢的，SRAM 跑得快是它的长处，可断电了内容就全忘了。

## 拿段表对一遍数字

尺寸表报的 text 是 3012，咱们拿段表来核对它有没有撒谎：

```console
$ arm-none-eabi-objdump -h build/STM32F1.elf

build/STM32F1.elf:     file format elf32-littlearm

Sections:
Idx Name          Size      VMA       LMA       File off  Algn
  0 .isr_vector   0000010c  08000000  08000000  00001000  2**0
                  CONTENTS, ALLOC, LOAD, READONLY, DATA
  1 .text         00000ab8  0800010c  0800010c  0000110c  2**2
                  CONTENTS, ALLOC, LOAD, READONLY, CODE
  2 .data         0000000c  20000000  08000bc4  00002000  2**2
                  CONTENTS, ALLOC, LOAD, DATA
  3 .bss          00000004  2000000c  08000bd0  0000200c  2**2
                  ALLOC
...（后面还有 .comment、.ARM.attributes 和八个 .debug_* 段，VMA 全是 0、不占芯片内存，逐字略去）...
```

咱们把 `.isr_vector` 的 268 字节（0x10c）和 `.text` 的 2744 字节（0xab8）加起来，加出来的正好是 3012，跟尺寸表对上了。链接脚本里写的布局，编出来就是这样摆的：向量表在 0x08000000 起头，紧跟着的就是代码。

咱们要多花点工夫的是 `.data` 那一行，它的两个地址列并排躺在表里。VMA（运行地址，程序跑起来时变量住的地方）是 0x20000000，SRAM 的地址。LMA（装载地址，初值在 Flash 里存的那个副本的位置）记的是 0x08000bc4。链接脚本里那句 `>RAM AT >FLASH` 生成的就是这一对地址，咱们在纸面上读过的双地址，这里见到了编译器的落实。`.bss` 行的 LMA 列虽然也印了个数，不过它的标志里没有 LOAD，链接器没给它安排 Flash 里的内容，零值本来就是不用存的东西，咱们这么读就通了。

SRAM 那边此刻只住了 16 字节（data 的 12 加 bss 的 4），离 20 KB 的上限远得很。不过咱们心里得有数，眼下跑的只是点灯，以后堆上了外设缓冲区，咱们再回来对一遍这里的数。

## map 文件：每个变量住哪个门牌

data 那 12 字节里到底住着谁？咱们翻 CMake 顺手生成的 `STM32F1.map`，它是链接器的体检报告：

```text
.data           0x20000000        0xc load address 0x08000bc4
                0x20000000                        _sdata = .
 *(.data*)
 .data.SystemCoreClock
                0x20000000        0x4 CMakeFiles/STM32F1.elf.dir/home/charliechen/ST-Forge/third_party/STM32CubeF1/Drivers/CMSIS/Device/ST/STM32F1xx/Source/Templates/system_stm32f1xx.c.obj
                0x20000000                SystemCoreClock
 .data.uwTickFreq
                0x20000004        0x1 CMakeFiles/STM32F1.elf.dir/home/charliechen/ST-Forge/third_party/STM32CubeF1/Drivers/STM32F1xx_HAL_Driver/Src/stm32f1xx_hal.c.obj
                0x20000004                uwTickFreq
 *fill*         0x20000005        0x3
 .data.uwTickPrio
                0x20000008        0x4 CMakeFiles/STM32F1.elf.dir/home/charliechen/ST-Forge/third_party/STM32CubeF1/Drivers/STM32F1xx_HAL_Driver/Src/stm32f1xx_hal.c.obj
                0x20000008                uwTickPrio
                0x2000000c                        _edata = .
...（中间夹着一个零长度的 .igot.plt 段，两行略去）...
.bss            0x2000000c        0x4 load address 0x08000bd0
                0x2000000c                        _sbss = .
 *(.bss*)
 .bss.uwTick    0x2000000c        0x4 CMakeFiles/STM32F1.elf.dir/home/charliechen/ST-Forge/third_party/STM32CubeF1/Drivers/STM32F1xx_HAL_Driver/Src/stm32f1xx_hal.c.obj
                0x2000000c                uwTick
```

咱们把 data 的住户一个个认过去。`SystemCoreClock` 是 CMSIS 记系统频率的全局变量，它编在咱们上面 map 输出里见过的 system_stm32f1xx.c 里，`uwTickFreq` 和 `uwTickPrio` 是 HAL 初始化时填的两个小配置，`uwTick` 则是 HAL 数毫秒用的计数器，`SysTick_Handler` 每毫秒调用的 `HAL_IncTick` 加的就是它。咱们把 data 段的长度也对一遍：`SystemCoreClock` 的 4 字节、`uwTickFreq` 的 1 字节、`uwTickPrio` 的 4 字节，加出来的和是 9 字节，可段长印的是 0xc，也就是 12 字节的长度，差出来的 3 字节是 map 里那行 `*fill*`，它是链接器把 `uwTickFreq` 垫齐到 4 字节边界用的填充。`uwTick` 住在下面的 `.bss` 里，bss 的 4 字节就是它的地盘。

咱们在 map 里还能把链接脚本的符号一个个认出来，`_sdata`、`_edata`、`_sbss` 都被落实成了真地址。启动代码搬 data、清 bss 用的坐标就是它们，等您读到[本章最后一页的第一次 GDB](./08-first-gdb)，就能亲眼见到这几个数被装进寄存器的过程。

咱们开篇问的两条命令背后是什么，到这里就全有了着落。map 文件以后是咱们核对内存的家常工具，哪天您怀疑某个变量没被链接器扔掉，或者想知道 Flash 里还剩了多少空间，答案就印在 map 里了。

.bin 有了，接下来的事就是把它写进芯片了。[下一页的烧录链路](./07-flash-and-verify)把 `make flash` 展开出来的 OpenOCD 命令逐段看给您，再带着您把板上的预期现象一条条写清楚。
