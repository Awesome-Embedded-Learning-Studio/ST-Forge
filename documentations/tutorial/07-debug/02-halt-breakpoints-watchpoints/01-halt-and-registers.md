---
title: 停下来看寄存器
description: 让处理器停在 Debug state 是什么状态，调试器靠 DHCSR、DCRSR、DCRDR 把 R0 到 R15 和 xPSR 搬出来、停着的时候内存怎么读，以及模拟器快照与真板读数的差别。
chapter: 7
order: 1
tags:
  - toolchain
  - debug
difficulty: intermediate
---

# 停下来看寄存器

编程模型那一章的结尾，Thread 与 Handler 那一页留过一笔：GDB 的 `info registers` 要连上活的处理器才看得到，模拟器的快照 JSON 是模拟器替咱们翻好的一份<RefLink id="1" preview="Thread 与 Handler 一页：寄存器要连上活的处理器才看得到" />。这一页咱们就站到动手翻读数的那一侧去，把四个问题答清楚：调试器按了暂停之后，处理器在硬件上进了什么状态？停稳了之后，它靠哪几个寄存器把 R0 到 R15 和 xPSR 的读数搬出来？停着的时候，内存又是怎么读的？咱们在真板上看到的读数，跟模拟器拍的快照差在哪些地方？接板子的操作，序章黄金模板那一章的[第一次 GDB 那一页](../../00-foundations/05-golden-template/08-first-gdb)给过做法和预期（那页的板层是笔者没挂调试器时写的，会话的连法在环境篇调试那几页），咱们这里只讲背后的门道。

## 停下来，是进了 Debug state

咱们按了一下暂停之后，处理器进入的状态在架构手册里有自己的名字，咱们叫它 Debug state。手册的原话是这么说的：处理器在配置成遇调试事件就停机的前提下，调试事件来了之后，它就进了 Debug state。另有一条备用的路，它把调试事件交给了一个 DebugMonitor 异常去处理，咱们要说的 Debug state 并不包括它<RefLink id="2" preview="ARM DDI 0403E.e, B1.3.4 Debug state" />。咱们这一章走的是正式的停机，后文说的停都是这个意思。

控制停机的开关住在四个核心调试寄存器里。Cortex-M3 的技术参考手册在第 10 章把四个寄存器列成一张表，咱们用得着的地址从 0xE000EDF0 排到 0xE000EDFC：<RefLink id="3" preview="ARM DDI 0337E, 10.1, Table 10-1 Core debug registers" />

| 地址 | 名字 | 用途 |
| --- | --- | --- |
| 0xE000EDF0 | DHCSR | 停机、单步的开关，外加处理器状态的回读 |
| 0xE000EDF4 | DCRSR | 指明这次要搬的是哪个寄存器，只写 |
| 0xE000EDF8 | DCRDR | 搬运的数据落在这一格里 |
| 0xE000EDFC | DEMCR | 管向量捕获和调试监视器的开关 |

CMSIS 把四个寄存器包成了一个结构体，基地址就定义在头文件里，咱们在仓库的 CubeF1 子模块里现查给您看：

```bash
grep -n "CoreDebug_Type\|CoreDebug_BASE\|DHCSR;\|DCRSR;\|DCRDR;\|DEMCR;" \
  third_party/STM32CubeF1/Drivers/CMSIS/Include/core_cm3.h
```

```output
1256:  __IOM uint32_t DHCSR;                  /*!< Offset: 0x000 (R/W)  Debug Halting Control and Status Register */
1257:  __OM  uint32_t DCRSR;                  /*!< Offset: 0x004 ( /W)  Debug Core Register Selector Register */
1258:  __IOM uint32_t DCRDR;                  /*!< Offset: 0x008 (R/W)  Debug Core Register Data Register */
1259:  __IOM uint32_t DEMCR;                  /*!< Offset: 0x00C (R/W)  Debug Exception and Monitor Control Register */
1260:} CoreDebug_Type;
1387:#define CoreDebug_BASE      (0xE000EDF0UL)                            /*!< Core Debug Base Address */
1399:#define CoreDebug           ((CoreDebug_Type *)     CoreDebug_BASE)   /*!< Core Debug configuration struct */
```

咱们打交道打得最多的是 DHCSR。它一个寄存器干了两个方向的活：咱们写它的时候递进去的是命令，咱们读它的时候拿回来的是状态，所以手册给它配了两套位表。写的时候高半字是钥匙，咱们必须填 0xA05F，钥匙不对的话整个写操作都会被硬件忽略<RefLink id="4" preview="ARM DDI 0337E, 10.2.1, Table 10-2 的 DBGKEY 行" />。写侧的命令位和读侧的状态旗，咱们用得上的列在下面<RefLink id="5" preview="ARM DDI 0403E.e, C1.6.2 DHCSR 位表（另见 ARM DDI 0337E, 10.2.1, Table 10-2）" />：

| 位 | 名字 | 读还是写 | 它管什么 |
| --- | --- | --- | --- |
| 0 | C_DEBUGEN | 写 | 总开关，停机调试的使能位 |
| 1 | C_HALT | 写 | 写 1 让处理器停，读回 1 表示已经停了 |
| 2 | C_STEP | 写 | 写 1 的话走一条指令再停 |
| 3 | C_MASKINTS | 写 | 单步和停着的时候，把 PendSV、SysTick 和可配置外设中断挡在外面，NMI 挡不住 |
| 16 | S_REGRDY | 读 | 寄存器搬运完没完的握手旗 |
| 17 | S_HALT | 读 | 1 表示处理器此刻待在 Debug state 里 |
| 18 | S_SLEEP | 读 | 1 表示处理器睡着了 |

有一处边界咱们得记牢：C_DEBUGEN 只能由调试端口写进去，处理器上跑的软件去写它会被忽略<RefLink id="5" />。跑飞了的程序手里没有钥匙，它自己送不了自己进 Debug state，能按停它的只有外头接着的调试器。停机的动作，手册给过一份四步的例子，这里看的是停机的两步，搬运的两步放在下一节<RefLink id="4" />：往 DHCSR 写 0xA05F0003，这半个字里装着的是钥匙 0xA05F，低两位则是 C_DEBUGEN 和 C_HALT 的取值。然后咱们轮询 DHCSR，等 S_HALT 变成了 1，就说明芯片已经停稳了，有资格做搬运了。

```mermaid
flowchart LR
    A["调试器写 DHCSR<br/>钥匙 0xA05F + C_DEBUGEN + C_HALT"] --> B["处理器进入 Debug state<br/>置 S_HALT = 1"]
    B --> C["调试器写 DCRSR<br/>REGSEL 选寄存器"]
    C --> D["处理器在寄存器和 DCRDR 之间搬运<br/>搬完置 S_REGRDY = 1"]
    D --> E["调试器读 DCRDR<br/>拿到读数"]
```

## 停稳之后，寄存器一个个搬出来

停稳了要读 R3、要读 xPSR，咱们走的是 DCRSR 和 DCRDR 这一对。DCRSR 是个只写的号码牌，咱们往里写编号，就等于告诉了处理器这次要搬哪个寄存器，也把读还是写的方向告诉了它，写的一瞬间 S_REGRDY 会被清 0。处理器把选中的寄存器和 DCRDR 之间搬完一趟之后，它再把 S_REGRDY 置回了 1，调试器轮询到它变 1 了，才去读 DCRDR 里的数<RefLink id="6" preview="ARM DDI 0403E.e, Use of DCRSR and DCRDR" />。所以读一个寄存器的完整次序是这样的：咱们写 DCRSR 选号，咱们轮询 S_REGRDY 等它回到 1，咱们读 DCRDR 拿数。写回去就多了一步，数要写进 DCRDR 的格子里，然后咱们写 DCRSR，号码牌上的方向位 REGWnR 填 1<RefLink id="6" />。

号码牌上能填的编号，手册也列了表<RefLink id="7" preview="ARM DDI 0403E.e, C1.6.3 DCRSR 的 REGSEL 位表" />，咱们把 Cortex-M3 用得上的部分誊在下面：

| REGSEL 编号 | 它选中的寄存器 |
| --- | --- |
| 0 到 12 | 通用寄存器 R0 到 R12 |
| 13 | 当前的 SP |
| 14 | LR |
| 15 | DebugReturnAddress，退出 Debug state 之后从哪儿继续执行，停机的落点就在这里 |
| 16 | xPSR |
| 17 | MSP，主栈指针 |
| 18 | PSP，进程栈指针 |
| 20 | CONTROL、FAULTMASK、BASEPRI、PRIMASK 四个打包在一个词里 |

R0 到 R15 加上 xPSR 加上两个栈指针的这一套名单，正合 GDB 的 `info registers` 报出来的名单，处理器本体那一章咱们认过它们的名字<RefLink id="8" preview="寄存器名单页与 Thread 与 Handler 页的 info registers 名单" />。名单里没有单独的 pc 一行，咱们也不奇怪：停着的时候，程序计数器就是 15 号那个继续执行的地址，调试器把它显示成了 pc。xPSR 还有一处跟软件指令不一样的地方，值得咱们单独记：走 DCRDR 的搬运通道的话，xPSR 的所有位都能读全也能写全，而软件里用 MRS 指令读它的话有些位永远读到 0，手册把两条路的差别写成了对照<RefLink id="6" />。咱们在调试器里看到 flags 变了，靠的是 DCRDR 的特权通道。

## 停着的时候，内存也是随便读的

寄存器之外的，是内存：停着的时候调试器还能直接读内存，咱们看变量、看栈靠的都是它。权限上手册写得干脆：调试端口使能或者 S_HALT 为 1 的时候，DAP 是可以访问全部内存的。DAP 的名字是调试访问口，它就是调试器伸进芯片里的手。反过来看的话，调试没使能又没停机的时候，普通内存区间在权限表里写的是 No access<RefLink id="9" preview="ARM DDI 0403E.e, C1.3 DAP access permissions, Table C1-6" />。所以您在 GDB 里敲 `x/16xw` 看一段栈，命令的背后走的是 AHB-AP 的内存访问，就是[调试口一节里讲 SWD 的那一页](../01-debug-port/01-swd-protocol)讲过的那个访问口，技术参考手册第 11 章的 11.7 节有它的位表，它跟处理器自己的取指访存是分开的两条路。这权限还解释了咱们以前没想明白的一件事：只要调试使能了，DAP 读内存的权限就是全开的，停不停机咱们都读得到。那咱们为什么还是要让芯片停下来再看内存？因为程序跑着的时候内存一直在变，咱们读回来的值对不上哪个确定的瞬间，等咱们把它停进 Debug state，内存就不动了，咱们读到的才是同一个瞬间的读数。

## 跟模拟器快照对一对

模拟器那边咱们已经有一张现成的快照。处理器本体那一章拍过复位第 0 步的 JSON，里面的 `pc` 是 0x080001d4、`sp` 是 0x20005000、`xpsr` 是 0x01000000，R0 到 R12 排着的一排 0<RefLink id="10" preview="开机第一张快照页的 step0.json" />。真板上一样看得到：咱们接上 ST-Link（调试探针，电脑靠它够到芯片里的调试端口），按环境篇的办法起了会话，`info registers` 报出来的就是同一份名单，咱们能看到 pc、sp、lr、xpsr、msp、psp 都在，R0 到 R12 也在名单上排好了。名单是能对上的，至于数字本身的对错，咱们得等真板的实验跑过了才敢说，笔者在这里只认名单。

差的地方有三处，咱们一处一处说。模拟器的快照随时可以拍，它直接读的是自己内存里的数据结构，跑到哪一步咱们都能要上一张。真板的寄存器就不一样了，它们装在处理器的小肚子里，咱们在存储总线上找不到它们，所以咱们得让处理器停进 Debug state，再走 DCRSR 和 DCRDR 的搬运，咱们才拿得到数。这也是为什么环境篇里每次暂停、每步单步之后面板才会刷新。第二处差的是复位值。模拟器给 R0 到 R12 排了干净的 0，手册写的是复位后未知值，真芯片上电的时候那一排装的是随机残数<RefLink id="10" />。咱们哪天在真板上停了一次复位断点，看到的 R0 就未必是 0。第三处差在看的时机上。模拟器的快照能拍在任意步数上，真板的寄存器读数只属于停住的那一刻，咱们要不一样的瞬间就得学会下断点和单步。断点的硬件是怎么把处理器拦下来的？这个问题留给下一页。

::: details 实验记录（待补）
验证层：真板（咱们手里的开发板，把 ST-Link 接好、按环境篇调试篇的办法起一个会话）。
要观察什么：咱们在主循环里下断点停住，然后读 R0 到 R15 的读数，xPSR 和 SP 的读数（msp 与 psp 两个）也要读。
预期现象：咱们应当看到 pc 落在断点那一行的地址上，sp 指在 20 KB SRAM 末尾往下的某个位置（黄金模板就是咱们一直在用的模板工程 project/0_template，它的栈顶是 0x20005000），xPSR 的 T 位是 1。
手册依据：ARM DDI 0403E.e 的 C1.6.3 节 DCRSR 位表（REGSEL 16 号是 xPSR、17 号是 MSP、18 号是 PSP），加上 ARM DDI 0337E 第 10 章的停机次序。
记录：待填的模板，笔者还没在开发板上停过这次机，读数咱们一笔都没有。
:::

这一页咱们动过手的是四个核心调试寄存器里的三个：DHCSR 管停机和状态回读，干搬运的是 DCRSR 和 DCRDR 这对搭档，DEMCR 咱们这一页没动，向量捕获和调试监视器的事归它管，断点那一页咱们才请它出场。往下一个问题是：咱们不按暂停的话，处理器能不能自己停下来？答案咱们得问断点，它就住在 Flash Patch and Breakpoint（缩写 FPB）这个装断点的小模块里，干的就是配断点的活，[下一页](./02-breakpoints)的主角就是它。

<ReferenceCard>
  <ReferenceItem
    id="1"
    author="ST-Forge 教程"
    title="处理器本体一章，Thread 与 Handler：换班靠异常，特权靠 CONTROL"
    chapter="GDB 的 info registers：寄存器要连上活的处理器才看得到"
  />
  <ReferenceItem
    id="2"
    author="Arm Limited"
    title="Armv7-M Architecture Reference Manual, ARM DDI 0403E.e"
    publisher="Arm"
    year="2018"
    chapter="B1.3.4 Debug state"
    quotes="A processor enters Debug state if it is configured to halt on a debug event, and a debug event occurs. || The alternative debug mechanism, where a debug event generates a DebugMonitor exception, does not cause entry to Debug state."
  />
  <ReferenceItem
    id="3"
    author="Arm Limited"
    title="Cortex-M3 r1p1 Technical Reference Manual, ARM DDI 0337E"
    publisher="Arm"
    year="2006"
    chapter="10.1, Table 10-1 Core debug registers"
    quotes="0xE000EDF0 Read/Write Debug Halting Control and Status Register || 0xE000EDF4 Write-only Debug Core Register Selector Register || 0xE000EDF8 Read/Write Debug Core Register Data Register || 0xE000EDFC Read/Write Debug Exception and Monitor Control Register."
  />
  <ReferenceItem
    id="4"
    author="Arm Limited"
    title="Cortex-M3 r1p1 Technical Reference Manual, ARM DDI 0337E"
    publisher="Arm"
    year="2006"
    chapter="10.2.1, 10.3 Core debug access example"
    quotes="Debug Key. 0xA05F must be written whenever this register is written. Reads back as status bits [25:16]. If not written as Key, the write operation is ignored and no bits are written into the register. || Write 0xA05F0003 to the Debug Halting Control and Status register. This enables debug and halts the core. || Wait for the S_HALT bit of the Debug Halting and Status Register to be set. This indicates that the core is halted."
  />
  <ReferenceItem
    id="5"
    author="Arm Limited"
    title="Armv7-M Architecture Reference Manual, ARM DDI 0403E.e"
    publisher="Arm"
    year="2018"
    chapter="C1.6.2 Debug Halting Control and Status Register, DHCSR"
    quotes="S_HALT, bit[17] Indicates whether the processor is in Debug state: 0 In Non-Debug state. 1 In Debug state. This bit is read-only. || S_REGRDY, bit[16] A handshake flag for transfers through the DCRDR: Writing to DCRSR clears the bit to 0. Completion of the DCRDR transfer then sets the bit to 1. || Halting debug enable bit: 0 Disabled. 1 Enabled. || This bit can only be written by the DAP, it ignores writes from software."
  />
  <ReferenceItem
    id="6"
    author="Arm Limited"
    title="Armv7-M Architecture Reference Manual, ARM DDI 0403E.e"
    publisher="Arm"
    year="2018"
    chapter="C1.6.4 Use of DCRSR and DCRDR"
    quotes="In Debug state, writing to DCRSR clears the DHCSR.S_REGRDY bit to 0, and the processor then sets the bit to 1 when the transfer between the DCRDR and the Arm core register, special-purpose register, or Floating-point Extension register completes. || All bits of the xPSR registers are fully accessible. The effect of writing an illegal value is UNPREDICTABLE. || This differs from the behavior of MSR and MRS instruction accesses to the xPSR, where some bits RAZ, and some bits are ignored on writes."
  />
  <ReferenceItem
    id="7"
    author="Arm Limited"
    title="Armv7-M Architecture Reference Manual, ARM DDI 0403E.e"
    publisher="Arm"
    year="2018"
    chapter="C1.6.3 Debug Core Register Selector Register, DCRSR"
    quotes="0b0000000-0b0001100 Arm core registers R0-R12. For example, 0b0000000 specifies R0, and 0b0000101 specifies R5. || 0b0001101 The current SP. See also values 0b0010001 and 0b0010010. || 0b0001110 LR. || 0b0001111 DebugReturnAddress || 0b0010000 xPSR. || 0b0010001 Main stack pointer, MSP. || 0b0010010 Process stack pointer, PSP."
  />
  <ReferenceItem
    id="8"
    author="ST-Forge 教程"
    title="处理器本体一章，寄存器名单"
    chapter="R0 到 R15、xPSR、CONTROL 的名字与用途"
  />
  <ReferenceItem
    id="9"
    author="Arm Limited"
    title="Armv7-M Architecture Reference Manual, ARM DDI 0403E.e"
    publisher="Arm"
    year="2018"
    chapter="C1.3 DAP access permissions, Table C1-6"
    quotes="When DBGEN is asserted or DHCSR.S_HALT == 1, meaning all debug is enabled, the DAP can access all memory. || 0x00000000-0xDFFFFFFF Rest of memory, DBGEN deasserted and non-invasive debug not enabled: No access."
  />
  <ReferenceItem
    id="10"
    author="ST-Forge 教程"
    title="处理器本体一章，开机第一张快照"
    chapter="step0.json 与 R0-R12 复位未知值的对照"
    quotes="R0 到 R12 这一排整齐的 0，是模拟器给的干净开局。合同里写的是复位后这十三个寄存器为未知值，真芯片上电时它们装的是随机残值。"
  />
</ReferenceCard>
