---
title: "数据观察点：DWT 的四个比较器与 uwTick 这个地址"
description: "某个地址被读写时让处理器停下来，靠的是 DWT 在数据总线上的地址比较，这一页讲谁在比、怎么比、匹配了停在哪"
chapter: 7
order: 3
tags: [toolchain, debug]
difficulty: intermediate
---

[上一页](./02-breakpoints)咱们把断点讲完了，FPB 的六个取指比较器盯着的是取指地址，管的是“程序跑到了哪一行”。可咱们调试的时候经常要问另一类问题：“这个变量到底被谁改了？它被读走的频率有多高？”这类问题的停点不在指令上，落在了数据上，所以咱们得有部件盯着数据总线上流过的地址。这一页咱们答的就是这个：某个地址被读或者被写的时候，咱们怎么让处理器停下来，又是谁在替咱们盯着数据总线。

证据咱们当场就能取。黄金模板用的 HAL 库里有一个全局变量 `uwTick`，SysTick 的中断每来一次，它的值就加一，咱们熟知的 `HAL_Delay` 靠它计时，咱们就拿它当这一页的靶子。它住在内存里的哪个位置，`nm` 直接告诉咱们：

```bash
.dsh/rewrite/tools/firmware_probe.sh nm -n | grep uwTick
```

```output
20000004 D uwTickFreq
20000008 D uwTickPrio
2000000c B uwTick
```

咱们看到 `uwTick` 落在 SRAM 的 0x2000000C，占了四个字节，正好按一个字的边界对齐，咱们要盯的就是它。下面这一页的全部演示都拿它当靶子。

## 谁在盯着数据总线：DWT

盯数据的是另一个单元，咱们给它报个名字。上一页的 FPB 全称是 Flash Patch and Breakpoint unit，挂在取指的那一侧。数据这一侧的部件叫 DWT，它的全称是 Data Watchpoint and Trace unit，咱们把它直译成数据观察点与追踪单元，它的寄存器从 0xE0001000 排起。技术参考手册给它的职能列了四条，头一条就是咱们要的：它有四个比较器，您可以把每个都配成硬件的观察点，也可以配成 ETM 的触发、PC 采样的触发，或者数据地址的采样触发<RefLink id="1" preview="Cortex-M3 r1p1 TRM (ARM DDI 0337E), 1.2.6 DWT" />。ETM 这个名字咱们得给您交代一下，它的全称是 Embedded Trace Macrocell，咱们译成跟踪宏单元，它干的是把指令执行流导出去给片外跟踪设备看，咱们后面讲输出通道的时候还会讲到它。

这个数目在咱们手里这颗核上是定死的，比较器出厂就造好了四个。架构手册把比较器的个数留给实现，从零到十五个都是合法的，真正的数目要您读 DWT_CTRL 寄存器的 NUMCOMP 字段才知道，您读出来是几就是几<RefLink id="2" preview="Armv7-M ARM (ARM DDI 0403E.e), C1.8.1 The DWT comparators" />。这个数 Arm 替咱们写在技术参考手册里了，咱们手里这颗是四个，所以您调试的时候同时能挂的观察点最多四个，超了数目调试器会拒绝，或者自己去想绕开的办法。FPB 的六个取指比较器咱们在上一页对过一遍，这里的四个跟它们一样，是硅片里的电路数目，再多的一路都没有。

四个比较器里还有一点分工上的差别，咱们把要紧的两处交代给您。DWT_COMP0 除了比地址，您还能拿它跟周期计数器 CYCCNT 比，那是[下一页](./04-cycle-counter)的主题，咱们到那边再看。DWT_COMP1 还能比的是数据值本身，抓的场景是“当这个地址被写入某个特定值的时候停”，对应的开关是功能寄存器里的 DATAVMATCH 位<RefLink id="3" preview="Cortex-M3 r1p1 TRM (ARM DDI 0337E), Table 11-15 DWT Comparator Registers" />。它有个版本上的变化值得您留意：技术参考手册的版本差异一节里写明了，r1p1 相对 r1p0 的变化，是把数据值匹配改成了实现期可配置，芯片厂造芯片的时候可以不要它<RefLink id="4" preview="Cortex-M3 r1p1 TRM (ARM DDI 0337E), 1.9.2 Differences between r1p0 and r1p1" />。手册给的检验办法，咱们给您转述成白话：往 DWT_FUNCTION1 的 DATAVMATCH 位写 1 再读回来，读得回来的就是有，读不回来的就是这颗芯片没实现。咱们没在板上验过，所以您要用数据值匹配，您得自己验一下。

## 三个寄存器定一次比较

每个比较器是由三个寄存器管着的，咱们拿比较器 1 当例子把三个都过给您看，其余三个只是地址错开 0x10 的关系。

头一个是存比较值的 DWT_COMP1，地址 0xE0001030，咱们往这里写比较的值。比地址的时候这里放地址，比数据值的时候放那个数据<RefLink id="5" preview="Cortex-M3 r1p1 TRM (ARM DDI 0337E), Table 11-6 DWT register summary" />。您要给 `uwTick` 设观察点，咱们就在这里写 0x2000000C。

第二个是管掩码的 DWT_MASK1，地址 0xE0001034，低四位存的是掩码宽度，咱们得给您讲清它的用法。手册给的匹配式是 `(ADDR & (~0 << MASK)) == COMP`，意思是地址的低 MASK 位在比较时被当成看不见的，一个比较器于是能管住一片地址<RefLink id="6" preview="Cortex-M3 r1p1 TRM (ARM DDI 0337E), Table 11-16 DWT Mask Registers" />。您只盯 `uwTick` 一处，咱们就把 MASK 写成 0，一对一地只比 0x2000000C 本身。您要盯着从 0x20000000 起的 64 个字节，咱们就把 MASK 写成 6，比较值咱们写成 0x20000000 那头。手册还补了一句细的，咱们给您念出来：实际比较比这个式子稍微复杂一点，为的是同一个地址不管以哪种宽度出现在总线上都能匹配上，COMP 是 3 的话能匹配对 0 的字访问，因为 3 落在那个字的范围里头。咱们平时盯单个变量，MASK 用 0 就够了。

第三个是定动作的 DWT_FUNCTION1，地址 0xE0001038，它决定匹配了之后干什么。比较方式由低四位的 FUNCTION 字段选，咱们把跟观察点有关的几档列给您<RefLink id="7" preview="Cortex-M3 r1p1 TRM (ARM DDI 0337E), Table 11-18 Settings for DWT Function Registers" />：

| FUNCTION | 比较对象 | 匹配后干什么 |
| --- | --- | --- |
| 0100 | 取指地址（PC） | 产生 PC 观察点调试事件 |
| 0101 | 数据地址 | 读访问时产生观察点调试事件 |
| 0110 | 数据地址 | 写访问时产生观察点调试事件 |
| 0111 | 数据地址 | 读或写都产生观察点调试事件 |

读访问、写访问、读写都报的观察，加上按 PC 值的观察，四档就是全部的观察点用法了。咱们要抓“谁改了 `uwTick`”，就把 FUNCTION 的低四位写成 0110。手册在表的注释里另有一句，咱们转给您：按 PC 值设观察点并不推荐，因为它停的时机在指令执行完之后，主要的用途是给 ETM 当触发。咱们盯数据，走 0101 到 0111 的几档就好。

匹配的路径咱们画成图，您顺着箭头看一遍：

```mermaid
flowchart LR
    A["内核发起数据访问<br>地址 0x2000000C 走上数据总线"] --> B{DWT 四个比较器<br>并行比地址}
    B -- 没有比较器匹配 --> C[访问照常完成<br>处理器没有感觉]
    B -- COMP1 匹配 --> D{FUNCTION1 字段}
    D -- 0110 且是写访问 --> E[产生观察点调试事件]
    E --> F[停机或进 DebugMonitor<br>DFSR.DWTTRAP 置 1]
    F --> G[调试器接管<br>您看到停在改它的指令后]
```

匹配之后走的是哪条出口，咱们照上一页的路子给您讲。停机调试使能了（DHCSR 的 C_DEBUGEN 写 1），处理器就停了下来，进的是调试状态。DebugMonitor 使能了（DEMCR 的 MON_EN 写 1），处理器走的异常的路子。两个都关着的话，架构手册写了，处理器就把观察点调试事件直接忽略掉了，程序照样跑它的，您什么反应都看不到<RefLink id="8" preview="Armv7-M ARM (ARM DDI 0403E.e), Watchpoint debug event generation" />。事件停下的瞬间，调试故障状态寄存器 DFSR 里的 DWTTRAP 位置 1，调试事件表登记它的时候，写成的是“观察点匹配，来源 DWT”这样的条目，咱们往里写 1 就把它清掉了<RefLink id="9" preview="Armv7-M ARM (ARM DDI 0403E.e), Table C1-8 Debug events" />。您在 GDB 里看到停下来的时候，调试器靠读的就是这些寄存器，才知道这次停是观察点引起的。

时序上还有一件事咱们得单独交代，因为它直接关系到您怎么看停点。观察点调试事件跟引发它的指令是异步的，架构手册说的是异常模型把它当成中断来对待，处理器停在访问完成之后的位置，架构手册替咱们给这个停点下了定义，咱们给您译成白话：假如程序按顺序往下跑，停点就是引发调试事件的指令后头、还没有执行过的头一条指令的地址<RefLink id="10" preview="Armv7-M ARM (ARM DDI 0403E.e), Watchpoint debug event generation" />。落到咱们这个例子上：写 `uwTick` 的 `str` 是执行完了之后才停的，您看到的 PC 通常已经指到后头了。所以您读现场的时候别盯着停下的指令找答案，咱们教您往回看一步，翻出刚刚完成的写访问。

## 拿 uwTick 实际设一次

寄存器咱们都认识了，设观察点其实就是往某组三个寄存器里写三个数的事。该备的证据咱们当场备齐，来看 `uwTick` 是谁写的。HAL 源码里负责这件事的是 `HAL_IncTick`，它跟着每一次 SysTick 中断把 `uwTick` 的值加一，变量的本体定义在 `stm32f1xx_hal.c` 的第 79 行：

```c
__IO uint32_t uwTick;
```

写它的指令长什么样，咱们把反汇编跑出来给您看：

```bash
.dsh/rewrite/tools/firmware_probe.sh objdump -d --disassemble=HAL_IncTick
```

```output
08000298 <HAL_IncTick>:
 8000298:	4a03      	ldr	r2, [pc, #12]	@ (80002a8 <HAL_IncTick+0x10>)
 800029a:	4b04      	ldr	r3, [pc, #16]	@ (80002ac <HAL_IncTick+0x14>)
 800029c:	6811      	ldr	r1, [r2, #0]
 800029e:	781b      	ldrb	r3, [r3, #0]
 80002a0:	440b      	add	r3, r1
 80002a2:	6013      	str	r3, [r2, #0]
 80002a4:	4770      	bx	lr
 80002a6:	bf00      	nop
 80002a8:	2000000c 	.word	0x2000000c
 80002ac:	20000004 	.word	0x20000004
```

咱们带您把这段读一遍。地址 0x80002a8 那个字里存的就是 0x2000000C，`HAL_IncTick` 开头两条 `ldr` 把它和 `uwTickFreq` 的地址装进 r2 和 r3，中间算出新的计数值，最后落到 0x80002a2 的 `str r3, [r2, #0]` 上，`uwTick` 就是它写回去的。按名字写它的只有 `HAL_IncTick`，咱们在 nm 和全量反汇编两边都对过，没有第二个按名字写它的地方。不过还有一处暗着的写，咱们也得给您交代：`uwTick` 正好是 BSS 段的头一个字，咱们查过 `nm`，`_sbss` 其实也落在 0x2000000C，所以 `Reset_Handler` 里的清零循环从它起头逐字写零，用的就是 0x80001f6 的 `str`，头一下写到的就是 `uwTick`，启动代码就这样把它的值清成了 0。这么一来，这个地址上就有两个写入者，启动段的清零循环算一个，然后 `HAL_IncTick` 的加一算另一个，您设观察点的时候，两处都可能让您停下来。

调试器替咱们做的事，翻译过来就是往某个比较器的 COMP、MASK、FUNCTION 三个寄存器各写一个数，写完观察点就生效了，落到四个比较器里的哪一个，分配的事调试器自己包了。写操作咱们说“它往寄存器写”，中间其实还要经过调试接口的总线访问，协议按 ADIv5（Arm 的调试接口规范第五版，调试器和芯片之间说话的协议）的规范走，调试器通过 MEM-AP 这个访问端口去够 SoC 里内存映射的调试部件，DWT 就是部件里的一个<RefLink id="11" preview="Arm ADIv5 (ARM IHI 0031F), MEM-AP" />。协议您不用自己碰，您只要知道调试器写的对象，就是咱们前面讲的这几个寄存器。

::: details 实验记录（待补）
验证层：真板（咱们手里的 Blue Pill 接上 ST-Link，调试器给咱们下硬件观察点就行）。
要观察什么：咱们让程序停在 `main` 入口，等启动段跑完了，再给 0x2000000C 这个地址设一个写观察点，然后咱们让它接着跑，咱们要看的，是它头一回停下来的位置。
预期现象：咱们进了 `main` 之后，按名字写 `uwTick` 的就只剩 0x80002a2 的 `str`（咱们在上面反汇编里贴了），观察点事件又是异步的，停点落在访问完成之后的位置，所以咱们预期 PC 落在 0x80002a4 的 `bx lr` 附近，往回看一步就是刚完成的写。有个分支您得留意，要是观察点在复位之前就设上了，启动代码清 BSS 时用的 0x80001f6 的 `str` 也会匹配，咱们预期头一回停就落在它上头，所以观察起点得选在复位之后。咱们替您算了下，这么停是每毫秒一回，咱们一秒钟就得停一千次。
手册依据：Cortex-M3 r1p1 技术参考手册的 11.5 节 DWT（编号 DDI 0337E）里，咱们取的是四个比较器和 FUNCTION 表 0110 一档，异步停点的说法取自架构手册 DDI 0403E.e 的观察点调试事件一节。
记录：待填的模板，咱们还没在开发板上验证过，咱们本机也没有装调试器软件。
:::

## 观察点和断点怎么分

最后咱们把两个部件的分工收一收。FPB 的六个取指比较器在取指侧，比较的对象是取指地址，答的是“程序跑到哪一行停下来”。DWT 的四个比较器在数据总线侧，比较的对象是数据访问的地址，答的是“这个地址什么时候被碰”。两边产出的是同一种调试事件，停机之后您看到的寄存器和内存，也是[前面](./01-halt-and-registers)那一页讲过的同一套东西，区别只在比较的输入。`HAL_Delay` 卡住不动的时候您想知道死在哪儿，您就下断点单步进去。`uwTick` 莫名其妙变成了奇怪的值，您想知道谁写的，您就下写观察点，让芯片自己把凶手指给咱们看。

<ReferenceCard>
  <ReferenceItem
    id="1"
    author="Arm Limited"
    title="Cortex-M3 r1p1 Technical Reference Manual, ARM DDI 0337E"
    publisher="Arm"
    year="2006"
    chapter="1.2.6 DWT, 11.5 DWT"
    quotes="Four comparators that you can configure either as a hardware watchpoint, an ETM trigger, a PC sampler event trigger, or a data address sampler event trigger"
  />
  <ReferenceItem
    id="2"
    author="Arm Limited"
    title="Armv7-M Architecture Reference Manual, ARM DDI 0403E.e"
    publisher="Arm"
    year="2021"
    chapter="C1.8.1"
    quotes="The DWT unit can include between 0 and 15 comparators. The DWT_CTRL.NUMCOMP field indicates the number of implemented comparators"
  />
  <ReferenceItem
    id="3"
    author="Arm Limited"
    title="Cortex-M3 r1p1 Technical Reference Manual, ARM DDI 0337E"
    publisher="Arm"
    year="2006"
    chapter="Table 11-15"
    quotes="DWT_COMP1 can also compare against data values so that data matching can be performed (DATAVMATCH)"
  />
  <ReferenceItem
    id="4"
    author="Arm Limited"
    title="Cortex-M3 r1p1 Technical Reference Manual, ARM DDI 0337E"
    publisher="Arm"
    year="2006"
    chapter="1.9.2"
    quotes="Data value matching for watchpoint generation has been made implementation time configurable || Test the availability of data matching by writing and reading the DATAVMATCH bit in DWT_FUNCTION1"
  />
  <ReferenceItem
    id="5"
    author="Arm Limited"
    title="Cortex-M3 r1p1 Technical Reference Manual, ARM DDI 0337E"
    publisher="Arm"
    year="2006"
    chapter="Table 11-6"
    quotes="DWT_COMP1 Read/write 0xE0001030 || DWT_MASK1 0xE0001034 || DWT_FUNCTION1 0xE0001038"
  />
  <ReferenceItem
    id="6"
    author="Arm Limited"
    title="Cortex-M3 r1p1 Technical Reference Manual, ARM DDI 0337E"
    publisher="Arm"
    year="2006"
    chapter="Table 11-16"
    quotes="DWT matching is performed as: (ADDR & (~0 << MASK)) == COMP || the actual comparison is slightly more complex to enable matching an address wherever it appears on a bus"
  />
  <ReferenceItem
    id="7"
    author="Arm Limited"
    title="Cortex-M3 r1p1 Technical Reference Manual, ARM DDI 0337E"
    publisher="Arm"
    year="2006"
    chapter="Table 11-18"
    quotes="b0100 Watchpoint on PC match || b0101 Watchpoint on read || b0110 Watchpoint on write || b0111 Watchpoint on read or write || PC match is not recommended for watchpoints because it stops after the instruction"
  />
  <ReferenceItem
    id="8"
    author="Arm Limited"
    title="Armv7-M Architecture Reference Manual, ARM DDI 0403E.e"
    publisher="Arm"
    year="2021"
    chapter="C1.8 Watchpoint debug event generation"
    quotes="If both Halting debug and the DebugMonitor exception are disabled, the processor ignores the watchpoint debug event"
  />
  <ReferenceItem
    id="9"
    author="Arm Limited"
    title="Armv7-M Architecture Reference Manual, ARM DDI 0403E.e"
    publisher="Arm"
    year="2021"
    chapter="Table C1-8"
    quotes="Watchpoint | Halt and DebugMonitor | DWTTRAP | Watchpoint match in DWT, including PC match watchpoint"
  />
  <ReferenceItem
    id="10"
    author="Arm Limited"
    title="Armv7-M Architecture Reference Manual, ARM DDI 0403E.e"
    publisher="Arm"
    year="2021"
    chapter="C1.8"
    quotes="A watchpoint debug event is asynchronous to the instruction that caused it. The exception model treats debug watchpoint events in the same way it treats interrupts || For all other debug events, including PC match watchpoints, DebugReturnAddress is the address of the first instruction that both: In a simple sequential execution of the program, executes after the instruction that caused the debug event || Has not been executed"
  />
  <ReferenceItem
    id="11"
    author="Arm Limited"
    title="Arm Debug Interface Architecture Specification ADIv5, ARM IHI 0031F"
    publisher="Arm"
    year="2020"
    chapter="C2 The Memory Access Port (MEM-AP)"
    quotes="Memory-mapped resources, such as debug peripherals, for which ADIv5 defines a Memory Access Port (MEM-AP) programmers' model || The MEM-AP provides access to zero, one, or more debug components"
  />
</ReferenceCard>
