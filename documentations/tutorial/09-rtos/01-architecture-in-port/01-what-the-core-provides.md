---
title: 处理器给 RTOS 的三样东西
description: 抢占式调度器靠处理器的哪几样硬件才能换任务、进临界区。两个栈指针、SVC 与 PendSV 两个异常、BASEPRI，每一件都对着手册和 FreeRTOS 移植层源码认一遍。
chapter: 9
order: 1
tags:
  - blue-pill
  - rtos
  - cortex-m3
difficulty: intermediate
---

# 处理器给 RTOS 的三样东西

咱们前面把[链接与运行时的章节](../../06-linking-and-runtime/)走完了，固件已经能自己站起来跑了，外设的章节又给它配齐了能干活的外设。咱们从这一章起换个问题问：想在这样一块 Blue Pill 上跑抢占式多任务的时候，处理器得给调度器哪些东西？这一页咱们把答案列成三样的单子，咱们逐样对着手册把它认清楚，后面的几页再逐行读移植层怎么用它们，最后咱们再看节拍的来源和内存的预算够不够。

笔者把三样列在这儿，您后面每碰上一件都能回这儿对号：

- 第一样是处理器配的两把栈指针，MSP 管的是异常和内核，PSP 是交给任务的，CONTROL 寄存器里有一个位负责选当前的栈。
- 第二样是 SVC 和 PendSV 这两个系统异常，SVC 负责把第一个任务带起来，PendSV 负责任务之间的切换。
- 第三样是 BASEPRI 寄存器，它能挡住中低级别的中断，级别高的照常进来，内核的临界区就是靠它做的。

咱们在下面的几节里一件一件看它们为什么是这三样，每一件都对着手册和移植层的源码认，源码住在 `.refs/freertos-kernel` 下的 `portable/GCC/ARM_CM3/`，版本是 FreeRTOS 的内核 V11.1.0。

```mermaid
flowchart LR
    A["任务代码<br/>Thread 模式，走 PSP"] -->|"SVC：启动第一个任务"| B["内核<br/>Handler 模式，走 MSP"]
    A -->|"PendSV：切换任务"| B
    B -->|"BASEPRI：屏蔽中低优先级中断"| C["中断<br/>可以打断任务，打不断临界区"]
    B -->|"异常返回"| A
```

## 第一件：两把栈指针

裸机的程序从上电到断电只用 MSP 一把栈，这个咱们在[编程模型的章节](../../02-processor/)里确认过了，异常进出的时候硬件还会强制换用它。到了 RTOS 这里情况就变了：每个任务都有自己的栈，而任务跑在 Thread 模式里。Armv7-M 架构手册（ARM DDI 0403E.e）的 B1.3.1 节写得很直接，Handler 模式一律用的是 Main stack pointer，Thread 模式里是两把都可以用的（两种模式各自的处境，咱们在[Thread 与 Handler 那一页](../../02-processor/01-programming-model/07-thread-and-handler)见过）。硬件天生就把异常的世界和任务的世界分在了两把栈上，于是内核与中断走的栈是 MSP，任务走的栈是 PSP，谁也压不着谁的栈。

那 Thread 模式里到底用哪一把？决定权在 CONTROL 寄存器的 bit1 上，咱们写 1 它就换 PSP。咱们在[寄存器名册那一页](../../02-processor/01-programming-model/04-register-roster)亲手用 `msr` 写过这个位，也见过 PM0056（Rev 7）2.1.3 节写下的一条要求：换栈指针的 `msr` 后面必须紧跟一条 `isb`。调度器切换任务时干的就是这件事，把 PSP 从旧任务的栈顶换到新任务的栈顶，一条 `msr psp, r0` 加一条 `isb` 就办完了。

笔者把分工写具体些：任务切换要保存的上下文，大部分自动落在被中断任务的 PSP 栈上，那是 PM0056 在 2.3.7 节写的八个 32 位字组成的堆栈帧，R0 到 R3、R12、返回地址、PSR、LR，异常进入时的整套入栈动作在架构手册的 B1.5.11 节有对应的章节<RefLink id="1" preview="Armv7-M Architecture Reference Manual, B1.5.11 Exceptions on exception entry" />。内核操作 PSP 时读写的，也全在那个任务的栈里。没有了 PSP，每个任务就得自己手动搬自己的栈，切换的代码会重得没法看。

## 第二件：SVC 与 PendSV

咱们开头列的单子里，SVC 和 PendSV 走的都是异常的通道，因为异常是任务代码进内核的合法入口。

向量表的格式手册在 B1.5.3 节写明了：第 0 项是主栈指针的初值，之后每一项对应一个异常号的入口地址。咱们关心的两个异常号在 PM0056 的向量表（2.3.4 节）里排得清楚，它的图 12 给咱们排出了 SVCall 的 11 号，PendSV 的 14 号，还有 SysTick 紧跟着的 15 号。FreeRTOS 的移植层给它们各派了一个用场。

SVC 派的用场是启动第一个任务。`xPortStartScheduler` 做完了自己的准备工作以后，`prvPortStartFirstTask` 照着向量表第 0 项把 MSP 拨回了起点，跟着执行了一条 `svc 0`。这一下从 Thread 模式落进了 SVCall 的处理函数 `vPortSVCHandler`（`portable/GCC/ARM_CM3/port.c`，用的是 FreeRTOS 内核的 V11.1.0），它从当前任务的控制块里取出栈顶，咱们管这个块叫任务控制块（TCB），可以把它想成 FreeRTOS 给每个任务记栈顶和状态用的那一小块内存，下一页咱们细看。它把 R4 到 R11 从任务栈上弹了回来，把 PSP 指到任务栈的顶上，最后用一条 `bx r14` 做了异常返回。异常返回落回的是 Thread 模式，于是处理器就成了那个任务，从它上回被挂起的地方接着跑，第一个任务就这样跑起来了。[下一页](./02-first-task)咱们逐行看这个过程。

PendSV 派的用场是任务之间的切换。它的名字里的 pend 就是手动挂起的意思：内核往中断控制与状态寄存器 ICSR 的 bit28 写 1，PendSV 就挂起来了等触发。`portmacro.h` 里的 `portYIELD` 干的就是这个写动作，顺手跟了 `dsb` 和 `isb` 两条屏障。等真正执行切换的时机到了（比如 SysTick 的节拍中断发现该换任务了），挂起的 PendSV 才被处理器接下，走进了 `xPortPendSVHandler`，保存旧的任务、挑出新的任务、换了 PSP、最后返回。这一套在[上下文切换那一页](./03-context-switch)咱们逐行读。

还有一个问题笔者得替您问了：为什么要多绕一个 PendSV，SysTick 中断里直接切换不行吗？答案藏在级别的规定里。异常与中断那一章的[异常级别那一页](../../04-exceptions/01-exception-model/05-priority)已经给咱们交代过，级别（手册里的 priority）定的是出手次序的高低，咱们去查架构手册的 B1.5.4 节，那儿写的是数值小的级别高，活动中的异常只能被级别更高的异常打断。移植层在 `xPortStartScheduler` 里把 PendSV 和 SysTick 的级别设到了最低（`port.c` 里的注释原话是 `Make PendSV and SysTick the lowest priority interrupts`），而把 SVC 的级别设到了最高的位置。PendSV 的级别是最低的，任何中断都打断得了它，它也就永远不会赖在半路挡别的中断。再配上手册 B1.5.12 节写的咬尾（tail-chaining）：异常返回时若还有级别更高的异常挂着，处理器把出栈、入栈的一来一回都省掉了，直接进了下一个异常处理函数。PM0056 在 2.3.7 节给的白话版是：“栈弹出被跳过，控制直接转移到新的异常处理函数。”所以 PendSV 的出入栈一轮只有一次的代价，就算中断的密度再大，咱们也只付这一回。

## 第三件：BASEPRI 做的临界区

第三样东西解决的是咱们写内核时躲不开的老问题。内核的好几个全局变量（比如当前任务指针）要是更新到一半才闯进来一个中断，数据就花了。中断处理里要是也动了这些变量，花的就更多了。传统的做法是关掉总中断，可是 Cortex-M3 给了咱们一个更细的工具。

咱们翻开架构手册的 B1.4.3 节，里面介绍的屏蔽寄存器里就有 BASEPRI，条目写的它是一个 8 位的 `base priority mask`，管的是异常抢占所需要的级别门槛，写了 0 屏蔽就失效了。PM0056 的 2.1.3 节更白话：BASEPRI 是异常处理的最低级别门槛，BASEPRI 写了非零值以后，所有级别数值大于等于它的异常都不再被激活。Cortex-M3 只实现了高 4 位（PM0056 的 Table 9 写明 bits 7:4 是屏蔽位），所以能写进 BASEPRI 的有效值是 0x00 到 0xF0 这十六个 16 的倍数，拿它除以 16 得的就是档号，咱们写 0x20 的时候设的是第 2 档的门槛：档号 2 以上的异常（寄存器数值大于等于 0x20 的那批）全被挡在了门外，第 1 档、级别更高的中断照常进来。挡的是中低级别的，这就是比关总中断细的地方。

FreeRTOS 的移植层把它用成了临界区。`portmacro.h` 里的 `portDISABLE_INTERRUPTS` 就是 `vPortRaiseBASEPRI`，它把新值写进了 BASEPRI，跟着补了 `isb` 和 `dsb` 两条屏障，出临界区的时候把 BASEPRI 写回 0。中断服务程序里的版本还多一个动作，进去之前 `mrs` 把旧值读了回来，写完新值退出来的时候恢复旧值，嵌套了几层也不乱。笔者第一回读这段的时候把恢复那一步看漏了，心里纳闷出临界区为什么不写回 0，回头才看清中断里套着的临界区旧值可能本来就不是 0，恢复的正是它。写成 0x20 这个门槛值的是配置项 `configMAX_SYSCALL_INTERRUPT_PRIORITY`，移植层在 `xPortStartScheduler` 里专门读过第一个外设中断的级别寄存器的原始值来核对它（`port.c` 里 `ucMaxPriorityValue` 那一小段），因为它必须落在硬件实际实现的位上才有效。细节咱们在[临界区与 BASEPRI 那一页](./04-critical-section)再铺开。

## 模板固件里没有它们，小实验里有

三样东西咱们都认过了，咱们回头看看黄金模板固件。笔者翻出来的结果是一条 `mrs` 和 `msr` 都没有，用的是仓库里那个对编好的黄金模板固件跑 binutils 的小脚本 `firmware_probe.sh`，咱们真跑过一遍：

```bash
bash .dsh/rewrite/tools/firmware_probe.sh objdump -d | grep -cE "mrs|msr"
```

```output
0
```

裸机的程序一把 MSP 从头用到尾，不切任务也不碰级别的屏蔽，这三样在它那儿是一样都用不上的。为了亲眼看一看指令编出来的样子，笔者照移植层的用法编了一个小程序，把它放在了 `.dsh/rewrite/scratch/01-what-the-core-provides/msr_tour.s`，把 `mrs` 和 `msr` 各用了一遍：

```bash
arm-none-eabi-gcc -mcpu=cortex-m3 -mthumb -c msr_tour.s -o msr_tour.o
arm-none-eabi-objdump -d msr_tour.o
```

```output
msr_tour.o:     file format elf32-littlearm


Disassembly of section .text:

00000000 <tour>:
   0:	f3ef 8009 	mrs	r0, PSP
   4:	f3ef 8111 	mrs	r1, BASEPRI
   8:	2220      	movs	r2, #32
   a:	f382 8811 	msr	BASEPRI, r2
   e:	f3bf 8f4f 	dsb	sy
  12:	f3bf 8f6f 	isb	sy
  16:	2200      	movs	r2, #0
  18:	f382 8811 	msr	BASEPRI, r2
  1c:	f3ef 8308 	mrs	r3, MSP
  20:	4770      	bx	lr
```

咱们看 `movs r2, #32` 那一行，然后紧跟着的 `msr BASEPRI, r2` 把它写进寄存器，32 就是十六进制的 0x20，按除以 16 的折档是第 2 档的门槛。这个值只出现在笔者自己编的小程序里，模板固件里一条这样的指令都见不到，上面的 grep 数出来是 0。模板固件的 `SystemClock_Config` 里倒是也有一条 `movs r2, #32`，不过咱们看它的上下文就知道，它是给 `memset` 传的清零长度，笔者核的时候差些把它跟 BASEPRI 认作一路。咱们读寄存器用的是 `mrs`，写寄存器用的是 `msr`，两条指令编码的前半字节 `f3ef` 和 `f382` 不同，后面跟着的是寄存器的编号。这些寄存器在通用指令的世界里碰不到，它们的进出全靠 `mrs` 和 `msr` 两条专用指令。

有一处前提咱们得补上：上面那段汇编里没有函数调用的影子，所以用不上调用约定。真到了任务函数被调度器调起来的时候，您会看到 R0 到 R3 传的是参数，R4 到 R11 归被调的那一方保存，那套分工在[调用约定那一页](../../02-processor/03-assembly/04-calling-convention)摊过了表，上下文切换要保存的，正是归被调方保存的那一批。

::: details 实验记录（待补）
验证层：真正的开发板上（咱们手里的 Blue Pill，跑一个两个任务的 FreeRTOS 工程）。
要观察什么：咱们在 PendSV 处理函数的入口放一个断点，用调试器读 IPSR 和 PSP 的读数。
预期现象：咱们应当读到 IPSR 等于 14，PSP 指在当前任务的栈上，MSP 的值另算一份，依据是 PM0056 向量表里 PendSV 的异常号。
手册依据是 PM0056 Rev 7 的 2.3.4 节图 12，咱们按图 12 查到异常号 14 是 PendSV，咱们再看 2.1.3 节，IPSR 在 Handler 模式里读出的就是异常号。
记录：待填的模板，咱们还没在开发板上跑过这个工程。
:::

三样东西咱们点到这儿，下一页咱们逐行看调度器怎样用其中的 SVC，咱们跟着看它把第一个任务带起来。

<ReferenceCard>
  <ReferenceItem
    id="1"
    author="Arm Limited"
    title="Armv7-M Architecture Reference Manual, ARM DDI 0403E.e"
    publisher="Arm"
    year="2021"
    chapter="B1.3.1、B1.4.3、B1.5.3、B1.5.4、B1.5.11、B1.5.12"
  />
  <ReferenceItem
    id="2"
    author="STMicroelectronics"
    title="PM0056: STM32F10x Cortex-M3 programming manual"
    publisher="ST"
    year="2024"
    chapter="2.1.3、2.3.4、2.3.7"
  />
  <ReferenceItem
    id="3"
    author="FreeRTOS"
    title="FreeRTOS Kernel V11.1.0, portable/GCC/ARM_CM3（port.c、portmacro.h）"
    publisher="FreeRTOS"
    year="2024"
    chapter="MIT 许可，见仓库内 LICENSE.md"
  />
</ReferenceCard>
