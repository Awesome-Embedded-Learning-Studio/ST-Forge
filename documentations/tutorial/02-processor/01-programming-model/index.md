---
title: 寄存器组与编程模型：这颗处理器摊给软件的全部家当
description: 本章导览：ARMv7-M 规范与 Cortex-M3 内核的分工、开机第一张快照、二十张快照的单步表、寄存器名单与两个栈指针、xPSR 与 Thumb 位、IT 块、Thread 与 Handler 两种模式。
chapter: 2
order: 1
tags:
  - blue-pill
  - cortex-m3
difficulty: beginner
---

# 寄存器组与编程模型：这颗处理器摊给软件的全部家当

上一章咱们学的是黄金模板：一套工程从源文件到 ELF 固件的完整来路，收工时咱们正站在 Reset_Handler 的门口，GDB 问出了地址，反汇编也读了预告片。可门里头的处理器到底是个什么状态，咱们一眼都还没看着。本章咱们把门推开，办的事是清点家当：十六个带编号的寄存器咱们要认清，一小撮特殊寄存器咱们也要认，两种操作模式咱们还得会换班，它们合起来就是处理器摊给软件的全部。处理器里其余的部分咱们全都够不着：流水线咱们摸不到，总线咱们也摸不到，外设咱们更是从头到尾没碰过一次，咱们能直接摸到的只有名单。咱们把名单上的每件家当认清，是本章要您办的事。

开工用的家什也换了。黄金模板那一章咱们说好让模拟器当主力，本章起咱们兑现这句话。用的模拟器叫 micro-forge，它是一颗跑在咱们开发电脑上的 Cortex-M3，加载了 ELF 固件就能跑，还能把 CPU 的状态整份导出成 JSON。本章贴的每一段输出都是真跑出来的，编译与反汇编用的还是 arm-none-eabi 工具链。板子照旧没挂在笔者的机器上，只有真板才能看的观察，咱们明说预期，咱们不冒充它跑过。

要说需要什么底子，咱们也数得出来：会用 C 编译和链接多文件程序的您就够了。arm-none-eabi 工具链和 GDB 咱们都不用重装，GDB 和反汇编您在黄金模板那一章就用过。micro-forge 咱们本章起才让它当主力，是咱们头一回用的新面孔，您还没装的话，咱们按工具链站的安装页装好它就行。C 语言的硬件侧面那一章咱们看到过，led_on 的头一个参数走 r0。寄存器传参的分工，本章寄存器名单那一页帮您认清每个寄存器的专职，汇编那一篇讲调用约定（就是函数之间传参数、交返回值的时候，谁放在哪个寄存器里的分工）的时候再正面说全。眼下咱们办名单自己的事，把上面点过的人一个个认清。走完之后您能做什么呢：您能对着调试器里的寄存器名单叫出每个名字的专职，能看懂反汇编里 N、Z、C 这些标志位在动什么，也能说清 C 编译器替您安排的调用与返回，到了硬件上是哪几条指令在搬哪几个值，您全都对得上号。

## 本章路线

<ChapterNav variant="sub">
  <ChapterLink num="1" href="./01-isa-and-microarchitecture" desc="一份规范和一颗内核，指令集与微架构各管什么">
    ARMv7-M 与 Cortex-M3
  </ChapterLink>
  <ChapterLink num="2" href="./02-first-snapshot" desc="micro-forge 的第一张快照，两个数是硬件从向量表搬进来的">
    开机第一张快照
  </ChapterLink>
  <ChapterLink num="3" href="./03-single-step" desc="十九步的小汇编，每一步都安排了一个教学动作">
    放慢二十倍看：一张单步表
  </ChapterLink>
  <ChapterLink num="4" href="./04-register-roster" desc="R13 的编号底下藏着 MSP 与 PSP 两把指针">
    寄存器名单与两个栈指针
  </ChapterLink>
  <ChapterLink num="5" href="./05-xpsr-and-thumb" desc="APSR、IPSR、EPSR 共用一个字，末位 1 的谜底在这页">
    xPSR 与 Thumb 位
  </ChapterLink>
  <ChapterLink num="6" href="./06-it-block" desc="条件执行不靠跳转，IT 指令给最多四条指令排班">
    IT 块：if 不跳转也能干
  </ChapterLink>
  <ChapterLink num="7" href="./07-thread-and-handler" desc="SysTick 当火警做一次换班实验，CONTROL 管特权">
    Thread 与 Handler
  </ChapterLink>
</ChapterNav>

本章的验证范围咱们交代清楚。电脑上真跑过的有：IT 块、奇数函数指针、向量表那几段反汇编，咱们用 arm-none-eabi 工具链在开发电脑上真跑，贴的是真输出。模拟器是本章的主验证层：开机快照、二十张快照的单步表、PSP 分身、SysTick 换班，咱们全在 micro-forge 里真跑，快照就是咱们拿到的证据。剩下的留给真板，咱们在五个页面里各留了一处实验槽位：

- 开机快照那一页，请您读 R0 到 R12 复位后的读数，ARMv7-M 架构手册把这十三个寄存器的复位值写成未知值。
- 寄存器名单那一页，请您让调试器报 MSP、PSP 和 CONTROL 的读数。
- xPSR 那一页，请您看 T 位和函数指针的末位 1。
- IT 块那一页，请您单步到块里，读 IT 进度那几位。
- Thread 与 Handler 那一页，请您停进处理函数，读 LR 里的 EXC_RETURN 魔数和栈上的八个字。

五处槽位都等您把 ST-Link 接上，空着的模板咱们留在各页正文里，读数和现象由您随手填，咱们不替您编。

咱们把名单清点完，问题也跟着冒出来了。单步表里读指令读到的 PC，为什么永远不是当前指令的地址？跳转的代价为什么高？CPU 自己怎么抢在前头分辨下一条指令是 2 字节还是 4 字节？答案都记在取指令的路上，下一章[流水线](../02-pipeline/)咱们沿取指令的路往处理器深处走。

