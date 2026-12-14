---
title: Windows 线：从装工具到烧录调试
description: 工具链一章 Windows 原生线的导览页，说清这条线假定读者的电脑是什么系统、七页走完能做成什么、两条线怎么挑，再交代哪些命令和输出是笔者真跑出来的、哪些只写了用法。
chapter: 1
order: 1
tags:
  - toolchain
  - windows
difficulty: beginner
---

# Windows 线：从装工具到烧录调试

本线假设您的电脑装的就是 Windows，而且您不想为了给一块单片机编译程序，再给自己的系统套一层 WSL。WSL 是 Windows 里的 Linux 子系统，您在本线里用不上它，因为本线的工具从头到尾都装在 Windows 本身，您要装的工具就是 ARM GCC 工具链（把 C 代码编译成芯片能跑的机器码）、CMake（组织编译过程用的）、OpenOCD（跑在电脑上的烧录调试软件，它一头连调试器、一头连您编译出的固件）、Git 和 VS Code，您把它们逐个装好、逐个配好就齐了。笔者认为，您要是第一次搞嵌入式，从原生路线起步是最省心的一条。

笔者同时假设您已经会用 C 编译和链接多文件的程序，出了这一点，咱们不假设您碰过任何嵌入式的东西。您把七页从头走到尾，下面几件事就都做成了。您把上面那套工具逐个装好、逐个用版本号验过，把仓库里的模板工程编译出固件，拿 OpenOCD 经 ST-Link 调试器（一头插电脑 USB、一头接板子的调试硬件）把固件写进您手里的 Blue Pill（板上焊着 STM32F103C8T6 那颗芯片的开发板），再配上 GDB 在程序跑着的时候喊停、看变量和寄存器。等您把七页走完，装工具、编固件、烧录、调试这四件事您都亲手跑过一遍了，往后每一章要您动手的时候，用的就是您在这一线练熟的这套流程。

## 两条线，挑一条走

工具链这一章按开发平台分成两条线：您正在看的是 Windows 原生线，走 WSL 的读者看另一条。两条线的章节结构对得上，您在两边看到的页数和顺序都一样，可每一页里的命令、驱动和 USB 的处理各管各的。您按自己电脑的实际情况挑一条走完就行，笔者不推荐您两条都读，因为您多读一份命令清单，多出来的命令跟您的机器是对不上号的。

挑法咱们可以直接给。您的工具想直接装在 Windows 上，您读本线就对。您平时就在 WSL 里干活、习惯了那边的命令行，那就去另一条线的导览页 [WSL 线：从装工具到烧录调试](../wsl/index)，那边把 USB 权限和磁盘挂载的事都替您写好了。

## 本线的七页

七页的顺序就是您动手的顺序。第 1 页就会请您把 Blue Pill、ST-Link 和杜邦线备齐，请您照着引脚名字把调试器接好，不过前三页只让您装工具、看工程、读代码，您把板子接好之后放在电脑旁边备着就行，到了第四页，您才真把固件写进芯片。咱们说的“主线”，在这套教程里指的是序章到内存系统那几章的理论正文，笔者在本线的导览页里负责把动手步骤接回那些理论页，您在下面导航描述里看到的“主线”，说的都是它。最后一页讲的是硬件怎么挑、怎么备，您开工前翻一遍，掏钱之前心里就有数了。

<ChapterNav variant="sub">
  <ChapterLink num="1" href="./01-environment-setup" desc="装五样工具，逐个验版本，拿模板工程真编译一把">把工具备齐：Windows 上装 ARM GCC、CMake、OpenOCD 与 VS Code</ChapterLink>
  <ChapterLink num="2" href="./02-project-structure" desc="模板工程的骨架分几层，每层的细节送到主线哪一页">工程骨架导览：模板里有什么，细节去哪几页看</ChapterLink>
  <ChapterLink num="3" href="./03-code-walkthrough" desc="main.c 从上到下四步，每一行去主线的哪几页学">代码走读导览：main.c 的每一行在主线哪几页讲</ChapterLink>
  <ChapterLink num="4" href="./04-build-and-flash" desc="从源码到 .bin，再用 OpenOCD 经 ST-Link 写进芯片看灯闪">编译与烧录：在 Windows 上把固件写进 Blue Pill</ChapterLink>
  <ChapterLink num="5" href="./05-debugging" desc="配好 launch.json，按 F5 连上板子打断点、单步、看寄存器">调试：在 Windows 上用 GDB 连上板子</ChapterLink>
  <ChapterLink num="6" href="./06-stm32-basics" desc="时钟、寄存器、内存映射这些概念，去主线哪几站补">STM32 基础导览：这些概念去主线哪几站学</ChapterLink>
  <ChapterLink num="7" href="./07-hardware-appendix" desc="板子、调试器、供电和数据线怎么挑，排障按什么顺序查">硬件准备：Blue Pill、调试器与扩展模块</ChapterLink>
</ChapterNav>

您开工前要备齐这几样硬件。板子您用一块 Blue Pill，调试器您拿一个 ST-Link V2，克隆版您花十几块钱就能买到。线材您备四根母对母杜邦线，Micro-USB 线您备一根能传数据的。您往后想看程序往串口打的日志，再添一根几块钱的 USB-TTL 串口模块就够。这些东西各自的挑法、板子的真伪辨认和供电注意事项，[硬件准备](./07-hardware-appendix)那一页给您拢在一起了，您采购前把它过一遍，能省掉来回换货的麻烦。

## 本线的验证范围

笔者把七页里命令和输出的来路给您交代清楚，免得您把页面上的预期当成了笔者已经验证过的结果。电脑侧真跑出来的东西有两处。[工程骨架导览](./02-project-structure)里 `git submodule status` 打出的输出，是笔者在自己机器上真跑出来的，页里也注明了它没在 Windows 上跑过，您拿到手以行首的空格或减号为准。主线[黄金模板一章](../../00-foundations/05-golden-template/)里贴出的编译、反汇编和 GDB 查符号，是笔者在开发电脑上真跑过的，不过输出里印着的绝对路径来自笔者的 Linux 开发电脑，您在自己的 Windows 机器上照着敲，显示的是您自己的路径。

其余的命令块，包括每条版本检查、`cmake -G "MinGW Makefiles"` 加 `make` 的编译输出、`make flash` 的烧录输出和 OpenOCD 连板时的打印，给的是用法和您应当看到的样子，笔者并没有在 Windows 上逐字捕获过它们，有的输出块里还留着省略号占位。真板上才能看到的现象，比如板载灯一秒一闪、调试器里 GPIOC 输出寄存器的读数跟着翻转、芯片唯一 ID 读回来是一个 96 位的编号，[代码走读](./03-code-walkthrough)、[编译与烧录](./04-build-and-flash)、[调试](./05-debugging)、[基础导览](./06-stm32-basics)和[硬件准备](./07-hardware-appendix)这五页在各自的位置留了“实验记录（待补）”的槽位，笔者还没在开发板上把这些现象验证过。您哪天烧完固件，顺手把您的读数填进对应的槽位里就好，每一页该观察什么、预期读数是多少，槽位里都替您写好了。
