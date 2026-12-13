---
title: CTRL、LOAD、VAL 与校准值
description: SysTick 是内核自带的 24 位递减计数器，咱们拆它的四个寄存器，再拿黄金模板的反汇编看 HAL 往哪几个地址写了什么。
chapter: 4
order: 1
tags:
  - blue-pill
  - cortex-m3
  - systick
difficulty: beginner
---

# CTRL、LOAD、VAL 与校准值

上一站咱们在[内存地图那一页](../../03-memory/01-memory-map/01-4gb-map)上摔了一跤，读了一个没登记的地址，当场报了数据访问故障。故障报完之后处理器内部做了什么，上一章异常模型已经把这笔案子正面了结了。可咱们手上的程序光会处理故障还不够，咱们还得有一个能按时打断它的部件，不然每 1 毫秒来一回的活儿就得靠主循环自己掐表。编程模型那一章咱们拿 SysTick 演过一次[换班实验](../../02-processor/01-programming-model/07-thread-and-handler)，当时咱们只用它响铃，寄存器的底细一点没翻。本页咱们把它的底细翻出来：SysTick 到底是个什么，它的四个寄存器各管什么，一个 24 位的计数器又怎么滚出固定的时间间隔。寄存器的条款读完，咱们还在电脑上真跑一遍反汇编，看 HAL 开机的时候往哪几个地址写了什么值。

## SysTick 是个什么东西

SysTick 的全称是 system timer，翻成中文就是系统节拍定时器的意思，架构手册在 SysTick 那一章开头就交代了它的身份：Armv7-M 的实现必须带一个系统定时器，它是一个 24 位的、写入即清零的、往下数的、数到零回绕的计数器<RefLink id="1" preview="ARM DDI 0403E.e, B3.3 节 The system timer, SysTick" />。往下数的意思，咱们给它翻成大白话，就是拿一个大数当起点的，一格一格地往下减。数到零回绕的说法，说的是减到零之后再过一拍，硬件把一个预设的值装回来，它就接着往下减了。手册给它列的用途里，头一种就是咱们课程要用的：当 RTOS 的节拍定时器，按可编程的频率响，比如 100 Hz 这样的频率，每响一次就调一次 SysTick 的处理例程。

它跟您在 GPIO 那些地方打交道的通用外设有身份上的差别：SysTick 是 Cortex-M3 内核自带的，架构是 Arm 定下的，ST 在这里的发言权是零。所以它的住址不在 0x40000000 那片外设区，它住在内核的私有外设总线上，咱们在[内存系统那一章](../../03-memory/02-bus-matrix/03-bridges-and-mount-table)认过这片地界。地址表把它的四个寄存器排了出来<RefLink id="2" preview="ARM DDI 0337E 第 3 章 System Control，Table 3-1 处理器寄存器总表" />：

| 地址 | 寄存器 | 读写 | 复位值 |
| --- | --- | --- | --- |
| 0xE000E010 | SYST_CSR，控制与状态寄存器 | 读/写 | 0x00000000 |
| 0xE000E014 | SYST_RVR，重装值寄存器 | 读/写 | 不可预知 |
| 0xE000E018 | SYST_CVR，当前值寄存器 | 读/写，写即清零 | 不可预知 |
| 0xE000E01C | SYST_CALIB，校准值寄存器 | 只读 | 由实现给定 |

咱们其实不是头一回进这片地界。咱们在编程模型那一章做换班实验的时候，往 0xE000E014、0xE000E018 和 0xE000E010 里都写过了数，当时咱们要的是它响起来，四个寄存器的条款一位都没拆。本页咱们把欠下的逐位条款补齐。

四个寄存器在 CMSIS 里聚成了一个结构体，咱们照例问出真实路径，把定义从 `core_cm3.h` 里 grep 出来给您看：

```bash
.dsh/rewrite/tools/firmware_probe.sh path Drivers/CMSIS/Include/core_cm3.h
```

```output
/home/charliechen/ST-forge/third_party/STM32CubeF1/Drivers/CMSIS/Include/core_cm3.h
```

```bash
sed -n '695,700p' /home/charliechen/ST-forge/third_party/STM32CubeF1/Drivers/CMSIS/Include/core_cm3.h
```

```output
{
  __IOM uint32_t CTRL;                   /*!< Offset: 0x000 (R/W)  SysTick Control and Status Register */
  __IOM uint32_t LOAD;                   /*!< Offset: 0x004 (R/W)  SysTick Reload Value Register */
  __IOM uint32_t VAL;                    /*!< Offset: 0x008 (R/W)  SysTick Current Value Register */
  __IM  uint32_t CALIB;                  /*!< Offset: 0x00C (R/ )  SysTick Calibration Register */
} SysTick_Type;
```

```bash
grep -n "SysTick_BASE" /home/charliechen/ST-forge/third_party/STM32CubeF1/Drivers/CMSIS/Include/core_cm3.h
```

```output
1388:#define SysTick_BASE        (SCS_BASE +  0x0010UL)                    /*!< SysTick Base Address */
1394:#define SysTick             ((SysTick_Type   *)     SysTick_BASE  )   /*!< SysTick configuration struct */
```

四个成员的偏移 0x000、0x004、0x008、0x00C 跟地址表一字不差，基地址咱们拿 SCS 基址加 0x10 一算，算出来的就是 0xE000E010。SCS 的全称是 System Control Space，也就是内核的系统控制空间，咱们在异常模型的末页里见过它从 0xE000E000 排起。1394 行那个宏是把结构体指针指到这个基址上的，所以往后咱们在代码里写 `SysTick->CTRL`，硬件收到的就是往 0xE000E010 那个字访问。CALIB 的注释是 `R/`，它是只读的，所以 CMSIS 给它标 `__IM`。

## CTRL：总开关和两个状态位

控制与状态寄存器 SYST_CSR 只有四个位是有用的，咱们从低位往高位一个个数给您听<RefLink id="1" preview="ARM DDI 0403E.e, B3.3.3 节 SYST_CSR 位定义" />。第 0 位 ENABLE 是计数器的总开关，咱们写 1 的时候它就开跑了，写 0 的时候它就停下了。第 1 位 TICKINT 咱们管它叫报信开关，它决定的是数到零之后硬件要不要把 SysTick 异常挂起。咱们写 1，数到零的时候异常就被挂起了，中断就跟着来了。写 0 的话，它数到零了也不出声。

第 2 位 CLKSOURCE 管的是选时钟，这口钟咱们手里这块板子上有得挑，条款咱们下一段单独说它。

第 16 位 COUNTFLAG 管的是状态，咱们看它置位的时机，就只有计数器从 1 数到 0 的那一拍它才被硬件置成 1。清零的路咱们也得细说，咱们软件读一次 CTRL 它就清回 0，咱们往 VAL 里写任何值它也跟着被清掉，只有调试器读它的时候它才不清。

CLKSOURCE 在架构手册里的条款咱们翻译过来是：写 0 走的是实现自定义的外部参考时钟，写 1 走的是处理器时钟。要是实现没提供外部时钟的话，CLKSOURCE 读出来的就恒是 1，咱们写了也当没写。那咱们手里这块 F103 有没有外部时钟？有，而且这回轮到 ST 发言了。编程手册把 F103 上这口钟写得直白：CLKSOURCE 写 0 选的是 AHB/8，写 1 选的是处理器时钟，也就是 AHB 本身的那口钟<RefLink id="3" preview="PM0056 Rev 7, 4.5.1 节 STK_CTRL 的 CLKSOURCE 位" />。参考手册的时钟树一节补了另一半：外部参考时钟由 RCC 提供，是 HCLK 除以 8 得来的，SysTick 要挑的口子就在这两口钟里<RefLink id="4" preview="RM0008 Rev 21, 7.2 节 Clocks，RCC 提供 HCLK/8 给 SysTick 外部时钟" />。咱们拿顶格频率算笔数：选 1 的时候 72 MHz 一拍，选 0 的时候 9 MHz 一拍。

还有一条旁证咱们也备上了。校准值寄存器的 NOREF 位在 F103 上读出来是 0，它的意思是提供了独立的参考时钟。按架构的条款，NOREF 是 1 的时候，硬件会把 CLKSOURCE 强制成了 1，咱们清零也是清不动的。咱们这块芯片没受这个限制，两口钟咱们都能挑。这个位的出处和读数，咱们在校准值那一小节里再对一遍。

## LOAD 与 VAL：重装值和当前值

重装值寄存器 SYST_RVR 有用的只有低 24 位，RELOAD 位段装的是计数器数到零之后下一拍要装回的数。用法编程手册给了现成算式：要周期性的节拍，周期是 N 个时钟脉冲的话，RELOAD 咱们填 N 减 1。手册举的例子是要每 100 个脉冲响一次，RELOAD 填的是 99<RefLink id="3" preview="PM0056 Rev 7, 4.5.2 节，RELOAD 值的计算" />。为什么减 1，咱们算给您看：从 99 数到 0 一共走过 100 拍，起点就落在 99 上了，周期要是 N 个脉冲的话，起点就落在 N 减 1 上了。

24 位的上限把最长周期也定死了，咱们算一遍：RELOAD 最大到 0x00FFFFFF，换算出来的就是 16777215。咱们让计数器在 72 MHz 上从 16777215 数到 0，要走完 16777216 拍的时间，折下来约是 233 毫秒的时长。您想要更长的间隔，就得靠中断处理例程里的软件自己再数次数，下一页咱们跟着 HAL 看它怎么数。

RELOAD 填 0 的时候有一条特殊的条款，咱们给您交代在头里：条款说填 0 不算是出错，但计数器在下一次回绕之后就停在 0 上不动了，效果上等于咱们把计数器关了，跟 ENABLE 位是独立的。

当前值寄存器 SYST_CVR 存的是计数器此刻的读数，它的两条脾气跟直觉不合，咱们都摊开了说。头一条是这样的，咱们往里写任何值，清掉的是寄存器本身，写进去的数是不留的，COUNTFLAG 也跟着被清了。还有一条脾气更反直觉了，这样的清零不触发异常逻辑，SysTick 异常只由计数器自己数到 1 减 0 的那一拍引发，咱们清 VAL 是清不出中断的。两条都写在架构手册的操作一节里了。

操作一节还交代了开机次序的讲究，咱们照着做就不会踩偏。SYST_CVR 复位后的值不可预知，所以咱们得在开计数器之前把重装值写进 SYST_RVR，跟着咱们再写一次 SYST_CVR 把它清了零。这么做了之后，等咱们开了 ENABLE，计数器装的才是咱们要的起点，它不会从随机值数起的。咱们后面看反汇编的时候能看到 HAL 就是按这个次序来的，它写的次序是 LOAD，跟着把 VAL 清了，最后的一步才把 CTRL 开起来。

## 24 位怎么滚出固定的时间间隔

条款凑齐了，咱们把滚动的全程走一遍给您看。咱们设 CLKSOURCE 选 1，重装值咱们定 71999：

```mermaid
flowchart LR
    A["咱们写 LOAD = 71999<br/>清 VAL，开 ENABLE"] --> B["硬件把 71999 装进 VAL<br/>每个 AHB 时钟减 1"]
    B --> C["VAL = 1"]
    C --> D["下一拍 VAL = 0<br/>置 COUNTFLAG，按 TICKINT 挂起异常"]
    D --> B["下一拍重装 71999<br/>接着往下数"]
```

咱们算这笔时长：从 71999 数到 0 一共 72000 拍。AHB 跑 72 MHz 的时候，一拍的时间是 13.9 纳秒，72000 拍折出来正好是 1 毫秒的时长。数到 0 的那一拍 COUNTFLAG 置 1，TICKINT 要是也开着的话，SysTick 异常就被挂起了，下一拍 71999 就装回来了，循环就这么接着转下去。于是不管您的程序主循环跑到了哪里，每 1 毫秒硬件都准时来打断您一次，咱们只要在中断里记一次数，就有了毫秒表。HAL 的 uwTick 变量就是这么一毫秒一毫秒长起来的。

TICKINT 不开的时候也有用，咱们把用法也交代一下。程序可以只在 CTRL 的 COUNTFLAG 上打转：数到零的时候它置 1，咱们读一次 CTRL 它就归零了。咱们想在不使用中断的情况下量“某件事是不是在一个时限内做完了”，靠的就是这个位，架构手册把它列为 SysTick 的用途之一。

## 校准值寄存器：ST 装好的 9000

校准值寄存器 SYST_CALIB 是四个寄存器里唯一只读的。按架构手册的定义，它的 TENMS 位段装的是“为 10 毫秒（100 Hz）计时准备的重装值”，NOREF 位说的是外部参考时钟实现了没有，SKEW 位说的是 TENMS 这个数准不准，SKEW 为 0 表示 10 毫秒校准值是准的，为 1 表示因为时钟频率的关系这个数不精确<RefLink id="1" preview="ARM DDI 0403E.e, B3.3.6 节 SYST_CALIB 位定义" />。咱们看它的本意，是让软件省掉查时钟树的功夫，也能配出一个标准节拍的。

那 F103 上这些字段实际读出来是什么，咱们把 ST 的说法凑齐。编程手册 4.5.4 节把每个位都给了读数：NOREF 读回来的数是 0，表示提供了独立的参考时钟，频率就是 HCLK 除以 8 得来的。SKEW 读回来的数是 1，表示 1 毫秒的校准值不精确，因为 TENMS 的数到底是多少，它自己也不知道的。TENMS 位段写的是器件相关，要查器件的参考手册<RefLink id="3" preview="PM0056 Rev 7, 4.5.4 节 STK_CALIB" />。具体的数在参考手册里，10.1.1 节里就一句话：F103 的 SysTick 校准值定为 9000，SysTick 时钟取 9 MHz（最高 HCLK/8）的时候，它给出 1 毫秒的基准<RefLink id="4" preview="RM0008 Rev 21, 10.1.1 节 SysTick calibration value register" />。

咱们把这组数摆在一起看。9000 除以 9 MHz 得出来的正好是 1 毫秒，数本身是自洽的。但架构手册说 TENMS 是 10 毫秒的重装值，9 MHz 配 10 毫秒的话该填的是 90000，ST 装的 9000 对不上。SKEW 读的是 1，恰好就是架构留的后路，这个位在提醒咱们：F103 上的 TENMS 别按架构默认的解释用。ST 自己的解释写在编程手册里：HCLK 跑到最高频率、SysTick 选外部时钟时，SysTick 的周期是 1 毫秒。把两头的话合起来看，9 MHz 配 9000 折出的 1 毫秒就是 ST 给的器件行为，架构对 TENMS 的默认解释在这里被 ST 改掉了。知道这一点咱们就够用了，这个寄存器咱们从下面的反汇编里就能看到它压根没人读，那里它对 SysTick 只有写、没有一笔读的动作。

::: details 实验记录（待补）
验证层：真板（咱们手里的开发板，调试器接好了，读寄存器的读数就行）。
要观察什么：时钟跑起来之后，咱们用调试器读 0xE000E01C 处的 STK_CALIB。
预期现象：咱们应当读回 0x40002328，因为 TENMS 装的是 9000，SKEW 读的是 1，NOREF 读的是 0，拼出来的就是 0x40002328 这个值。
手册依据：RM0008 的 10.1.1 节写定了校准值 9000，PM0056 的 4.5.4 节写了 NOREF 读零、SKEW 读一。
记录：待填的模板，咱们还没在开发板上验证过。
:::

## 电脑上真跑：HAL 往哪几个地址写了什么

条款读完了，咱们拿黄金模板固件亲手核对一遍。模板上电时配 1 毫秒节拍的是 HAL_InitTick，它转手调用的就是 HAL_SYSTICK_Config，后者是 HAL 在 `stm32f1xx_hal_cortex.c` 里的一层壳，真正动手的还是 CMSIS 的 SysTick_Config，不过那个函数是内联的，符号表里挂名的是壳。咱们看一眼符号表，跟着咱们把壳反汇编出来：

```bash
.dsh/rewrite/tools/firmware_probe.sh nm
```

```output
08000368 T HAL_SYSTICK_Config
080001cc T SysTick_Handler
```

```bash
.dsh/rewrite/tools/firmware_probe.sh objdump -d --disassemble=HAL_SYSTICK_Config
```

```output
08000368 <HAL_SYSTICK_Config>:
 8000368:	3801      	subs	r0, #1
 800036a:	f1b0 7f80 	cmp.w	r0, #16777216	@ 0x1000000
 800036e:	d301      	bcc.n	8000374 <HAL_SYSTICK_Config+0xc>
 8000370:	2001      	movs	r0, #1
 8000372:	4770      	bx	lr
 8000374:	f04f 23e0 	mov.w	r3, #3758153728	@ 0xe000e000
 8000378:	2200      	movs	r2, #0
 800037a:	f04f 0cf0 	mov.w	ip, #240	@ 0xf0
 800037e:	2107      	movs	r1, #7
 8000380:	6158      	str	r0, [r3, #20]
 8000382:	4803      	ldr	r0, [pc, #12]	@ (8000390 <HAL_SYSTICK_Config+0x28>)
 8000384:	f880 c023 	strb.w	ip, [r0, #35]	@ 0x23
 8000388:	619a      	str	r2, [r3, #24]
 800038a:	4610      	mov	r0, r2
 800038c:	6119      	str	r1, [r3, #16]
 800038e:	4770      	bx	lr
 8000390:	e000ed00 	.word	0xe000ed00
```

咱们逐行对下来，每一条都跟前面读的条款对上了。开头 `subs r0, #1` 做的就是 N 减 1 的算式，接下去 `cmp.w r0, #16777216` 在查参数越没越出 24 位的界，越界的时候它就返回 1 报错，这正是 CMSIS 里 `if ((ticks - 1UL) > SysTick_LOAD_RELOAD_Msk)` 那句话的机器样子。

越界检查过了，三笔存储按咱们读过的次序来。`str r0, [r3, #20]` 往 0xE000E000 加 0x14 的地址写，也就是 SYST_RVR 收下了重装值。`str r2, [r3, #24]` 往 0xE000E018 的 SYST_CVR 写 0，按条款它把当前值和 COUNTFLAG 一起清了零，给开机一个干净的起点。最后 `str r1, [r3, #16]` 往 0xE000E010 的 SYST_CSR 写 7，写成二进制的话就是 0b111，ENABLE、TICKINT、CLKSOURCE 三位就全开了。CLKSOURCE 开着的时候，选的就是处理器时钟那一口，HAL 在这里替咱们做了选择，没留问咱们。

中间那一句 `strb.w ip, [r0, #35]` 是不碰 SysTick 的，它往 0xE000ED00 加 0x23 的一个字节写 0xF0。0xE000ED23 是 PRI_15 的最高字节，PRI_15 管的是 SysTick 异常在[向量表](../01-exception-model/02-vector-table)里排在哪一档，它的编号就是 15，写 0xF0 等于把它排到十六级里最低的一档。这个 0xF0 里的 15 从哪个宏里来、为什么要压到最低档，下一页咱们讲 HAL_InitTick 的时候一并拆了。

到这里咱们把本页的四样底细都翻完了：SysTick 是内核自带的 24 位递减计数器，四个寄存器从 0xE000E010 排到了 0xE000E01C，72 MHz 的处理器时钟配上 71999 的重装值滚出 1 毫秒的间隔，ST 装在校准寄存器里的 9000 按 9 MHz 也折算回 1 毫秒。一次节拍从触发到 HAL_Delay 出口的全过程，咱们在[下一页](./02-from-hal-init-to-delay)接着走。等节拍真的跑起来之后，咱们再到[观察页](./03-observe-one-interrupt)拿调试器拍一次中断的现场。

<ReferenceCard>
  <ReferenceItem
    id="1"
    author="Arm Limited"
    title="Armv7-M Architecture Reference Manual, ARM DDI 0403E.e"
    publisher="Arm"
    year="2021"
    chapter="B3.3.1 到 B3.3.6，The system timer, SysTick"
    quotes="An Armv7-M implementation must include a system timer, SysTick, that provides a simple, 24-bit clear-on-write, decrementing, wrap-on-zero counter with a flexible control mechanism || COUNTFLAG is set to 1 by a count transition from 1 to 0. COUNTFLAG is cleared to 0 by a software read of this register, and by any write to the Current Value register || Writing a value of zero to SYST_RVR disables the counter on the next wrap || Writing to SYST_CVR clears both the register and the COUNTFLAG status bit to zero. A write to SYST_CVR does not trigger the SysTick exception logic || When this bit is 1 [NOREF], the CLKSOURCE bit of the SYST_CSR register is forced to 1 and cannot be cleared to 0"
  />
  <ReferenceItem
    id="2"
    author="Arm Limited"
    title="Cortex-M3 Technical Reference Manual, r1p1, ARM DDI 0337E"
    publisher="Arm"
    year="2006"
    chapter="第 3 章 System Control，3.1.1 处理器寄存器总表"
    quotes="SysTick Control and Status Register, Read/write, 0xE000E010, 0x00000000 || SysTick Reload Value Register, Read/write, 0xE000E014, Unpredictable || SysTick Current Value Register, Read/write clear, 0xE000E018, Unpredictable || SysTick Calibration Value Register, Read-only, 0xE000E01C, STCALIB"
  />
  <ReferenceItem
    id="3"
    author="STMicroelectronics"
    title="PM0056: STM32F10xxx Cortex-M3 programming manual"
    publisher="ST"
    year="2018"
    chapter="4.5 SysTick timer (STK)"
    quotes="Bit 2 CLKSOURCE: 0: AHB/8, 1: Processor clock (AHB) || if the SysTick interrupt is required every 100 clock pulses, set RELOAD to 99 || A start value of 0 is possible, but has no effect || Bit 31 NOREF: Reads as zero. Indicates that a separate reference clock is provided. The frequency of this clock is HCLK/8 || Bit 30 SKEW: Reads as one || When HCLK is programmed at the maximum frequency, the SysTick period is 1ms"
  />
  <ReferenceItem
    id="4"
    author="STMicroelectronics"
    title="RM0008: STM32F101xx, STM32F102xx, STM32F103xx, STM32F105xx and STM32F107xx reference manual"
    publisher="ST"
    year="2021"
    chapter="7.2 Clocks，10.1.1 SysTick calibration value register"
    quotes="The RCC feeds the Cortex System Timer (SysTick) external clock with the AHB clock (HCLK) divided by 8 || The SysTick calibration value is set to 9000, which gives a reference time base of 1 ms with the SysTick clock set to 9 MHz (max HCLK/8)"
  />
</ReferenceCard>
