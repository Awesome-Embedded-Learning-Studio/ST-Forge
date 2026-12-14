---
title: "DWT 周期计数与实测节拍"
description: "一段代码到底花多少拍，靠内核自带的 DWT 周期计数器量，这一页讲开关在哪、计数器在哪、测量函数长什么样，以及板上依次要量的三件事"
chapter: 7
order: 4
tags: [toolchain, debug]
difficulty: intermediate
---

[上一页](./03-watchpoints)讲四个比较器分工的时候咱们留了半句：DWT_COMP0 除了拿去比地址，还能让咱们拿去跟周期计数器比，那半句咱们在这页兑现。调试这一章讲到这儿了，咱们手里的停机、断点和观察点，干的都是“让程序停下来看”的活，这一页咱们换个方向，让程序跑起来了，咱们量它跑得快不快。一段代码从进门到出门花了多少拍，答案咱们从一个寄存器里拿。前面几章欠下的实测，也都指着这页的工具。[流水线一章](../../02-processor/02-pipeline/)里咱们说过，跳转的补队拍数和写缓冲的半拍，咱们要量就得请周期计数器出场。[等待周期](../../03-memory/03-memory-physics/02-wait-states)和[预取缓冲](../../03-memory/03-memory-physics/03-prefetch-buffer)两页留的实测，量的是两等待加预取下的真实节奏，还有预取开关的性能差。[SRAM 执行那一页](../../06-linking-and-runtime/04-run-from-ram/01-run-from-ram)也留了两种放法的拍数对比。工具咱们在这页认全，文末的实验槽位照旧给您留着。

## 数拍子的部件：DWT_CYCCNT

咱们要用的部件就是上一页登过场的 DWT，它长在咱们这块芯片的内核里，咱们不用外加任何东西。DWT 的寄存器从 0xE0001000 排起，技术参考手册给它们列了张总表，咱们要的头两个都在表上：控制寄存器 DWT_CTRL 的地址是 0xE0001000，周期计数寄存器 DWT_CYCCNT 的地址是 0xE0001004<RefLink id="1" preview="Cortex-M3 r1p1 TRM (ARM DDI 0337E), Table 3-4 DWT register summary" />。手册把 CYCCNT 写成一个 32 位的自由计数器，咱们使能它之后，每个内核时钟来了它就加一，数满了 32 位就绕回零从头数。手册还替咱们列了它的用途，其中一条正是咱们要的：咱们拿结束和开始两个读数相减，中间过了多少拍就量出来了<RefLink id="2" preview="Cortex-M3 r1p1 TRM (ARM DDI 0337E), DWT Current PC Sampler Cycle Count Register" />。

咱们要开它的话，得过两道开关的手续。头一道在调试例外与监视控制寄存器 DEMCR（地址 0xE000EDFC）里，第 24 位的名字叫 TRCENA，手册写明了它必须置 1，DWT、ITM、ETM 们才开始它们的工作，为的是咱们不用追踪的时候省电<RefLink id="3" preview="Cortex-M3 r1p1 TRM (ARM DDI 0337E), 10.2.4 DEMCR, Table 10-4" />。第二道在控制寄存器 DWT_CTRL 的位 0，它的名字叫 CYCCNTENA，咱们把它置了 1，计数器才替咱们数，没使能的时候它一个数都不走<RefLink id="4" preview="Cortex-M3 r1p1 TRM (ARM DDI 0337E), Table 11-7 DWT Control Register, CYCCNTENA" />。手册另有一句给咱们的提醒，咱们照办就是：正常的用法里，使能之前要把计数器清了零。所以咱们的顺序是，开了 TRCENA 之后，把 CYCCNT 清了零，CYCCNTENA 的开关放在最后一步打开。

CYCCNT 数的只是内核时钟。咱们这块 F103C8T6 的主频最高 72 MHz，这是数据手册定的<RefLink id="5" preview="STM32F103x8/xB datasheet (DS5319), 72 MHz maximum frequency" />。所以 32 位计数器从零数到绕回，要过 2 的 32 次方除以 72 MHz，算下来约是 59.7 秒的时间。咱们量一段短代码的时候，窗口短得远远碰不上绕回的地方，两个读数咱们直接相减就是结果。

## 寄存器的定义，咱们拿头文件核一遍

寄存器的地址和位号，咱们不想靠记忆写给您，CMSIS 头文件里全有现成的，咱们当场用 grep 核一遍。DWT 在 CMSIS 里是一个结构体类型的映射，基址的定义单独一条，咱们把要紧的行抓出来：

```bash
grep -n "CYCCNT;\|CYCCNTENA_Pos\|DEMCR_TRCENA_Pos\|NOCYCCNT_Pos\|DWT_BASE\|CoreDebug_BASE" \
  third_party/STM32CubeF1/Drivers/CMSIS/Core/Include/core_cm3.h | grep -v Msk
```

```output
852:  __IOM uint32_t CYCCNT;                 /*!< Offset: 0x004 (R/W)  Cycle Count Register */
886:#define DWT_CTRL_NOCYCCNT_Pos              25U
928:#define DWT_CTRL_CYCCNTENA_Pos              0U
1307:#define CoreDebug_DEMCR_TRCENA_Pos         24U
1385:#define DWT_BASE            (0xE0001000UL)
1387:#define CoreDebug_BASE      (0xE000EDF0UL)
1397:#define DWT                 ((DWT_Type       *)     DWT_BASE      )
1399:#define CoreDebug           ((CoreDebug_Type *)     CoreDebug_BASE)
```

咱们带您把每一行对一遍。CYCCNT 在结构体里的偏移是 0x004，咱们把它加上基址 0xE0001000，得来的正是手册说的 0xE0001004。CYCCNTENA 的位号是 0，TRCENA 的位号是 24，都跟上一节的手册口径对上了。第 886 行还有一件事值得咱们说给您：头文件在第 25 位定义了 NOCYCCNT，它的意思是，有的芯片可以不带周期计数器。咱们手里这颗不用操心它，因为 r1p1 的技术参考手册在 DWT_CTRL 的位表里根本没有列这个位，NOCYCCNT 是 CMSIS 为了兼容别的核才备下的。您以后换了芯片写代码，读一遍这个位的值再决定，稳妥的做法就是这样。

## 一个最小的测量函数，咱们真编一遍

寄存器都认了，量法其实就三步，咱们开 TRCENA，把计数器清了零再使能，末了读两个数相减。咱们把这件事压成一个最小的函数，真在电脑上编给您看。咱们给它起个叫法叫开表：开表就是咱们把开 TRCENA、清零、再使能这三步装进同一个函数里，头一段咱们就写它：

```c
#define DEMCR      (*(volatile uint32_t *)0xE000EDFCUL)
#define DWT_CTRL   (*(volatile uint32_t *)0xE0001000UL)
#define DWT_CYCCNT (*(volatile uint32_t *)0xE0001004UL)
#define TRCENA     (1UL << 24)
#define CYCCNTENA  (1UL <<  0)

void dwt_cycle_counter_start(void)
{
    DEMCR      |= TRCENA;
    DWT_CYCCNT = 0;
    DWT_CTRL   |= CYCCNTENA;
}
```

第二段的活儿是量。咱们在进窗口之前读一次计数器存下起点，中间跑您要量的事，出来的时候再读一次，相减得到的差就是拍数。咱们拿一次加法当被量的活儿，好让窗口小到咱们一眼能看穿：

```c
uint32_t dwt_cycles_measured_by_us(volatile uint32_t *token)
{
    uint32_t start = DWT_CYCCNT;
    *token = *token + 1u;
    return DWT_CYCCNT - start;
}
```

咱们把两个函数一起交给 F103 的工具链，优化开到 Os 的档位，反汇编贴出来给您：

```bash
arm-none-eabi-gcc -mcpu=cortex-m3 -mthumb -Os -c cycle_counter.c -o cycle_counter.o
arm-none-eabi-objdump -d cycle_counter.o
```

```output
00000000 <dwt_cycle_counter_start>:
   0:	f04f 22e0 	mov.w	r2, #3758153728	@ 0xe000e000
   4:	f8d2 3dfc 	ldr.w	r3, [r2, #3580]	@ 0xdfc
   8:	f043 7380 	orr.w	r3, r3, #16777216	@ 0x1000000
   c:	f8c2 3dfc 	str.w	r3, [r2, #3580]	@ 0xdfc
  10:	2200      	movs	r2, #0
  12:	4b03      	ldr	r3, [pc, #12]	@ (20 <dwt_cycle_counter_start+0x20>)
  14:	605a      	str	r2, [r3, #4]
  16:	681a      	ldr	r2, [r3, #0]
  18:	f042 0201 	orr.w	r2, r2, #1
  1c:	601a      	str	r2, [r3, #0]
  1e:	4770      	bx	lr
  20:	e0001000 	.word	0xe0001000

00000024 <dwt_cycles_measured_by_us>:
  24:	4a03      	ldr	r2, [pc, #12]	@ (34 <dwt_cycles_measured_by_us+0x10>)
  26:	6851      	ldr	r1, [r2, #4]
  28:	6803      	ldr	r3, [r0, #0]
  2a:	3301      	adds	r3, #1
  2c:	6003      	str	r3, [r0, #0]
  2e:	6850      	ldr	r0, [r2, #4]
  30:	1a40      	subs	r0, r0, r1
  32:	4770      	bx	lr
  34:	e0001000 	.word	0xe0001000
```

咱们带您把开表那半段读一遍。0xe000e000 是系统控制空间的基址，加上偏移 0xdfc 得到的正是 DEMCR，`orr` 进去的是 0x1000000，也就是第 24 位的 TRCENA，所以头四条指令做的就是把 TRCENA 这道开关打开。后头 r3 装的是字面池里的 0xe0001000，`str r2, [r3, #4]` 把零写进了偏移 4，那是咱们在清 CYCCNT，最后两条把 CYCCNTENA 的那 1 位或进 CTRL 写回去，顺序跟手册要求的清零再使能一致。

测量的那半段更短。第 26 行 `ldr r1, [r2, #4]` 给咱们读进起点，中间 28 到 2c 三条是被量的加法，第 2e 行再读一次计数器的值，`subs` 算的是终点减起点，差值从 r0 交回给调用的人。您要量别的东西，把中间三条加法换成您自己的代码就行，其余的架子不动。有一处咱们得提醒您：窗口把首尾两条 `ldr` 自己的执行时间也算进去了，所以读数是“这段汇编”的拍数，比源代码看起来的要大一点，量的时候您心里要有这个底。

还有一条边界的说法，手册写得明白：计数器数的是内核时钟，唯独内核被调试器停住（halt）的时候它不数<RefLink id="2" preview="Cortex-M3 r1p1 TRM (ARM DDI 0337E), DWT Current PC Sampler Cycle Count Register" />。咱们单步调试停在半路的时候计数器也停，两个读数之间被停掉的时间不会混进结果里，这对咱们量拍数是个直接的便宜。反过来您也要留意，量真实的秒数别拿它，它量的是 CPU 真正跑了的拍数，睡觉的时间不在里头。

开头咱们从上一页接过来的那半句，咱们在这儿兑现。手册在比较器寄存器的位表里写明，DWT_COMP0 除了让咱们比地址，还能让咱们拿去跟 PC 采样计数器比，咱们要量的 CYCCNT 就是这个 PC 采样计数器<RefLink id="6" preview="Cortex-M3 r1p1 TRM (ARM DDI 0337E), Table 11-15 DWT Comparator Registers 0-3" />。配法咱们落在功能寄存器的位 7 上，这个位的名字叫 CYCMATCH，咱们查到它只有比较器 0 才有，咱们把它置了 1 之后比较器就改跟周期计数器比<RefLink id="7" preview="Cortex-M3 r1p1 TRM (ARM DDI 0337E), Table 11-17 DWT Function Register bit assignments, CYCMATCH" />。Armv7-M 架构手册（ARM DDI 0403E.e）把前提给咱们补全了：这一档只在 DWT_CTRL 的 NOCYCCNT 位读回来是 0 的核上才有，而且其余三个比较器一律没有<RefLink id="8" preview="Armv7-M Architecture Reference Manual (ARM DDI 0403E.e), C1.8.1 The DWT comparators" />。咱们手里这颗上一节刚核过，r1p1 的手册连 NOCYCCNT 这个位都没列，这个前提咱们天然满足。咱们配好之后，内核就在每条指令提交执行的时候，拿当前的计数值跟 DWT_COMP0 里放的数比，数到了它就按 FUNCTION 字段定的动作办，最常见的动作就是停下来。上一页咱们拿断点在某个地址停下来，这一档反过来咱们能在一个拍数上停下来，量代码和掐点这两件事咱们用的是同一颗计数器。

## 板上要量的事，咱们列在这儿

工具齐了，欠下的实测咱们都列在这儿，它们都得接上真板才出得了数。头一件是[等待周期页](../../03-memory/03-memory-physics/02-wait-states)和[预取缓冲页](../../03-memory/03-memory-physics/03-prefetch-buffer)一起欠的：两等待加预取的配置下，一段顺序代码的真实节奏到底是多少拍，咱们在那两页里只有机制层的划分，数咱们还没有量出来。第二件是预取开关的性能差，咱们拿同一小段代码，预取关着咱们量一轮，把预取打开了再量一轮，差值就是预取垫回来的部分。预取那页讲过开与关的限制，咱们只能在系统时钟 SYSCLK 低于 24 MHz 的时候切换，到时候咱们照它办。第三件是[SRAM 执行页](../../06-linking-and-runtime/04-run-from-ram/01-run-from-ram)留的半笔：咱们把同一个 `ramfunc` 放 Flash 和放 SRAM 各量一轮，取指挤 System 口到底慢了几拍，那页把预期和依据都写好了，就差咱们把读数填回去。

这些活共用咱们这页的开表和相减，您跑通一件就把读数填进对应的槽位，剩下的两件照着改配置再量。

::: details 实验记录（待补）
验证层：真板（咱们手里的 Blue Pill，咱们接上调试器就行，或者咱们让固件自己读寄存器也可以）。
要观察什么：咱们用这页的开表函数把 DWT_CYCCNT 使能起来，然后在两等待加预取的配置下，量一段顺序代码首尾两个读数的差。
预期现象：咱们预期差值落在手册给的零等待拍数之上，多出来的部分来自 Flash 的两个等待拍，具体的数咱们不编，量出来是多少咱们就写多少。
手册依据：Cortex-M3 r1p1 技术参考手册（ARM DDI 0337E）第 11 章的 DWT_CYCCNT 一节，咱们照它读计数器。等待拍的口径咱们按 RM0008（ST 给 STM32F103 写的参考手册）的 Flash 接口章节，配置的限制咱们在[等待周期](../../03-memory/03-memory-physics/02-wait-states)页对过。
记录：待填的模板，咱们还没在开发板上验证过，咱们本机也没有装调试器软件。
:::

::: details 实验记录（待补）
验证层：真板（咱们手里的 Blue Pill，咱们接上调试器就行，或者咱们让固件自己读寄存器也可以）。
要观察什么：咱们把预取关掉量一轮，把预取打开了再量一轮，比的是同一小段代码的两个读数。
预期现象：开预取的那一轮咱们预期读数更小，缩小的部分就是预取缓冲替 Flash 等待拍垫回来的，比例咱们拿 PM0075（ST 的 STM32F1 闪存编程手册）说的两倍上下的口径去对，对不上咱们就照实记。
手册依据：RM0008 Rev 21 的 3.3.3 节写了预取缓冲与 FLASH_ACR，咱们照它配。DWT 的读数法，咱们按 Cortex-M3 r1p1 技术参考手册的第 11 章。
记录：待填的模板，咱们还没在开发板上验证过。
:::

::: details 实验记录（待补）
验证层：真板（咱们手里的 Blue Pill，咱们接上调试器就行，或者咱们让固件自己读寄存器也可以）。
要观察什么：咱们把 `ramfunc`（[SRAM 执行页](../../06-linking-and-runtime/04-run-from-ram/01-run-from-ram)里搬进 SRAM 的那个函数）放 Flash 和放 SRAM 各跑一轮，咱们用周期计数器各量一次拍数。
预期现象：那页已经把预期写好了，咱们预期 SRAM 那一轮的读数更大，因为它的取指要挤 System 口跟别的访问排队，差多少拍咱们量出来才知道。
手册依据：Cortex-M3 r1p1 技术参考手册（ARM DDI 0337E）第 11 章的 DWT_CYCCNT 一节，咱们照它读计数器。总线排队的影响咱们按 RM0008 的总线矩阵章节，实验的铺垫在 [SRAM 执行页](../../06-linking-and-runtime/04-run-from-ram/01-run-from-ram)。
记录：待填的模板，咱们还没在开发板上验证过。
:::

<ReferenceCard>
  <ReferenceItem
    id="1"
    author="Arm Limited"
    title="Cortex-M3 r1p1 Technical Reference Manual, ARM DDI 0337E"
    publisher="Arm"
    year="2006"
    chapter="Table 3-4 DWT register summary"
    quotes="DWT_CTRL Read/write 0xE0001000 DWT Control Register || DWT_CYCCNT Read/write 0xE0001004 DWT Current PC Sampler Cycle Count Register"
  />
  <ReferenceItem
    id="2"
    author="Arm Limited"
    title="Cortex-M3 r1p1 Technical Reference Manual, ARM DDI 0337E"
    publisher="Arm"
    year="2006"
    chapter="DWT Current PC Sampler Cycle Count Register, 0xE0001004"
    quotes="When enabled, this counter counts the number of core cycles, except when the core is halted || CYCCNT is a free running counter, counting upwards. It wraps around to 0 on overflow || By subtracting a start and an end time, an application can measure time between in-core clocks (other than when Halted in debug). This is valid to 232 core clock cycles"
  />
  <ReferenceItem
    id="3"
    author="Arm Limited"
    title="Cortex-M3 r1p1 Technical Reference Manual, ARM DDI 0337E"
    publisher="Arm"
    year="2006"
    chapter="10.2.4, Table 10-4"
    quotes="TRCENA This bit must be set to 1 to enable use of the trace and debug blocks: Data Watchpoint and Trace (DWT), Instrumentation Trace Macrocell (ITM), Embedded Trace Macrocell (ETM), Trace Port Interface Unit (TPIU)"
  />
  <ReferenceItem
    id="4"
    author="Arm Limited"
    title="Cortex-M3 r1p1 Technical Reference Manual, ARM DDI 0337E"
    publisher="Arm"
    year="2006"
    chapter="Table 11-7 DWT Control Register bit assignments"
    quotes="CYCCNTENA Enable the CYCCNT counter. If not enabled, the counter does not count || In normal use, the debugger must initialize the CYCCNT counter to 0"
  />
  <ReferenceItem
    id="5"
    author="STMicroelectronics"
    title="STM32F103x8/xB datasheet, DS5319"
    publisher="ST"
    year="2025"
    chapter="72 MHz maximum frequency"
  />
  <ReferenceItem
    id="6"
    author="Arm Limited"
    title="Cortex-M3 r1p1 Technical Reference Manual, ARM DDI 0337E"
    publisher="Arm"
    year="2006"
    chapter="Table 11-15 DWT Comparator Registers 0-3 bit assignments"
    quotes="DWT_COMP0 can also compare against the value of the PC Sampler Counter (DWT_CYCCNT)"
  />
  <ReferenceItem
    id="7"
    author="Arm Limited"
    title="Cortex-M3 r1p1 Technical Reference Manual, ARM DDI 0337E"
    publisher="Arm"
    year="2006"
    chapter="Table 11-17 Bit functions of DWT Function Registers 0-3"
    quotes="CYCMATCH Only available in comparator 0. When set, this comparator compares against the clock cycle counter"
  />
  <ReferenceItem
    id="8"
    author="Arm Limited"
    title="Armv7-M Architecture Reference Manual, ARM DDI 0403E.e"
    publisher="Arm"
    year="2014"
    chapter="C1.8.1 The DWT comparators"
    quotes="Comparator 0 supports cycle count comparisons only if the DWT_CTRL.NOCYCCNT bit is RAZ || Other comparators never support cycle count comparisons || software selects these functions by setting DWT_FUNCTION0.DATAVMATCH to 0 and DWT_FUNCTION0.CYCMATCH to 1"
  />
</ReferenceCard>
