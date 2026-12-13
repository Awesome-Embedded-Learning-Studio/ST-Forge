---
title: 异常、中断与故障：一份名单
description: 哪些事件能让处理器放下手里的指令，它们各叫什么名字，出手次序由谁定，以及上一站读保留地址报出的那次访问故障，在芯片的名单里落在哪一项上。
chapter: 4
order: 1
tags:
  - blue-pill
  - cortex-m3
  - interrupt
difficulty: intermediate
---

# 异常、中断与故障：一份名单

[上一章的内存地图](../../03-memory/01-memory-map/01-4gb-map)里咱们读了一处没登记的地址，模拟器当场报了数据访问故障，压栈、取向量的活它一路都做了。可咱们当时没敢下断言，真芯片上的这一跳出会落到哪个状态，要等这一章把凭证交到咱们手上。这一页就把凭证的头一件发下来：那次失败的读，处理器把它当成了一件有名字、有编号、有级别高低的事来办，这类事咱们统称异常。这一页要回答的是三个问题，哪些事件能让处理器放下手里的指令，它们各叫什么，出手次序是谁定的。取证寄存器怎么用是[故障取证](./07-fault-forensics)那一页的正戏，咱们这里把名单本身认全。

## 异常是什么：事件变成了有编号的事

Armv7-M 架构手册给异常下的定义落在两段上。前一段叫异常的生成，事情发生了、被摆到处理器面前，这一段就算完了。后一段叫异常的处理，处理器执行进入、跑处理函数、执行返回的这整串动作都算在它的名下<RefLink id="1" preview="ARM DDI 0403E.e, B1.3.2 Exceptions：generation 与 processing 两段划分" />。上一章咱们看见的 DataAccessFault 就是前一段的产物，处理器把它登记了下来之后，后一段就紧跟着开始了，这正是当时模拟器把压栈、取向量都做了的缘由。

手册又把异常分成了四类，咱们一类类认。复位（Reset）是一种特殊的异常，它一来可能让当前的执行再也回不去，复位放开之后执行从一个固定的起点重来。SVC 指令触发的管理调用（SVCall，Supervisor Call）是应用程序去够操作系统里特权服务的路子。故障（Fault）是执行指令时出了错才报的异常，多数跟着出错的指令一起报出来，少数异步报出的不担保时序。剩下的都归中断（Interrupt），它们对指令流来说全是异步的，是芯片上别的部件来找处理器说话的路子<RefLink id="2" preview="ARM DDI 0403E.e, B1.3.2：Reset、SVCall、Fault、Interrupt 四类的定义" />。

除了名字，每个异常身上还带了三样东西。编号定了它住在向量表的哪个槽位，级别（手册里的 priority，白话说就是出手次序的高低）定了它什么时候能出手，向量则是内存里的一个字，里面存着这个异常的处理函数入口地址，手册管这样的函数叫 ISR，它的全名是 Interrupt Service Routine，中文里的叫法是中断服务程序<RefLink id="1" preview="ARM DDI 0403E.e, B1.3.2：每个异常有编号、优先级与向量" />。除了复位，咱们还能给每个异常报出它当下处在哪个状态。手册列了四个，Inactive 是没事故发生的，Pending 是事情报上来了但处理器还没腾出手，Active 是处理函数已经在跑了，Active and pending 的意思是还没跑完，同一个来源又报来了一桩<RefLink id="3" preview="PM0056 Rev 7, 2.3.1 Exception states" />。后面讲抢占和咬尾的页面都要用到这批状态，您在这里跟它们混个脸熟就够。

```mermaid
flowchart LR
    A["事件发生<br/>（外设请求、出错、定时器到点）"] --> B["登记为异常<br/>记编号、级别，置成 Pending"]
    B --> C{"级别比当前<br/>执行的够高吗"}
    C -->|"够"| D["进异常<br/>压栈、取向量、跑处理函数"]
    C -->|"不够"| E["挂在 Pending 等着"]
    E -->|"轮到它"| D
```

## 一份名单：编号 1 到 15 的内核异常

Armv7-M 架构把编号 1 到 15 的十五个内核异常定死了，外设中断排在编号 16 往后的地方<RefLink id="4" preview="ARM DDI 0403E.e, B1.5.2, Table B1-4 Exception numbers" />。PM0056（ST 给 Cortex-M3 内核写的编程手册）把每个的级别和触发时机列成了一张表<RefLink id="5" preview="PM0056 Rev 7, 2.3.2, Table 16 Properties of the different exception types" />，咱们把它搬到这颗芯片上，再添上 CMSIS 里的叫法：

| 异常编号 | CMSIS 的 IRQ 号 | 名字 | 级别 | 触发时机 |
| --- | --- | --- | --- | --- |
| 1 | 无 | Reset | -3，最高 | 上电或热复位 |
| 2 | -14 | NMI（不可屏蔽中断） | -2 | 外设上报或软件挂起 |
| 3 | -13 | HardFault（硬故障） | -1 | 别的异常处理不了的事 |
| 4 | -12 | MemManage fault | 可配置 | 存储保护相关的错 |
| 5 | -11 | BusFault | 可配置 | 总线上出的访问错 |
| 6 | -10 | UsageFault | 可配置 | 指令用得不对，比如未定义指令 |
| 7 到 10 | 无 | 保留 | 无 | 无 |
| 11 | -5 | SVCall | 可配置 | 执行 SVC 指令 |
| 12 | -4 | DebugMonitor | 可配置 | 调试监视事件 |
| 13 | 无 | 保留 | 无 | 无 |
| 14 | -2 | PendSV | 可配置 | 软件挂起的系统服务请求 |
| 15 | -1 | SysTick | 可配置 | 系统节拍计时器数到零 |
| 16 起 | 0 起 | 外设中断 IRQ0 到 IRQ42 | 可配置 | 片上外设上报 |

IRQ 号一栏里的负数是 CMSIS 故意定的。PM0056 在表下的注里写了缘由：为了给软件一个统一的写法，CMSIS 把 IRQ 号当唯一的说法，编号 15 以内的异常配上负数的 IRQ 号，外设中断那边配的是 0 起的正数<RefLink id="5" preview="PM0056 Rev 7, Table 16 注 1：CMSIS 只用 IRQ 号，内核异常配负值" />。您在 CMSIS 头文件和 HAL 源码里见到的 `SysTick_IRQn = -1` 就是这么来的，它跟异常编号 15 说的是同一个异常。

用词上咱们也把两类分开。咱们说的中断，指的是手册归在 Interrupt 名下的那一批。咱们数过的 NMI、PendSV、SysTick 都在里头，IRQ0 到 IRQ42 也全算在了里面。咱们说的故障，装的是 HardFault 这一类，MemManage 和 BusFault 也归进了这批，UsageFault 也算在了里面。PM0056 又把处理函数分了两组，中断的服务函数叫 ISR，故障的处理函数，连同 `NMI`、`PendSV`、`SVCall`、`SysTick` 的处理函数，手册给它们的合称是系统处理函数（system handler）<RefLink id="6" preview="PM0056 Rev 7, 2.3.3 Exception handlers：ISR、fault handler 与 system handler 的分组" />。这个分组的用处到配级别的寄存器那里才显出来，咱们到那儿再提。

## 这颗芯片的名字：43 个外设中断

编号是架构定的，可编号 16 之后住的是谁，架构就管不着了，这就要问芯片自己了。ST 给 F103 系列的每个中断源起了名字，名字写在 CMSIS 头文件 `stm32f103xb.h` 的 `IRQn_Type` 枚举里。咱们的 C8T6 是中容量型号，咱们拿 grep 数一遍这个枚举里有多少项：

```bash
sed -n '/typedef enum/,/} IRQn_Type/p' \
  third_party/STM32CubeF1/Drivers/CMSIS/Device/ST/STM32F1xx/Include/stm32f103xb.h \
  | grep -c '_IRQn *='
```

```output
52
```

咱们数出来的是 52 项。9 项是负数的内核异常，就是名单表里那 9 个有 IRQ 号的，剩下的 43 项全是外设中断，落在 IRQ0 到 IRQ42 的区间里。F103xB 的名单咱们不用凭印象记，头文件里的名单从 `WWDG_IRQn = 0`（窗口看门狗）一路排到了 `USBWakeUp_IRQn = 42`（USB 从挂起中唤醒），中间有咱们后面各章都要打交道的 `EXTI0_IRQn = 6`（外部中断线 0）、`TIM2_IRQn = 28`、`USART1_IRQn = 37`，每一个名字都对应向量表里的一个槽位。您写中断的时候查这个枚举就行。

向量表的槽位比 43 个多。咱们看一下 ST 启动文件（`startup_stm32f103xb.s`）里向量表的写法，43 个中断之后还跟着 7 个填 0 的字，末尾还多了一个 `BootRAM`，注释里标着它的偏移是 0x108，是留给从 RAM 启动用的<RefLink id="7" preview="STM32CubeF1 的 startup_stm32f103xb.s，g_pfnVectors 末尾的注释" />。这 7 个 0 咱们别错认成名单里那几个保留项，保留项住在表的前段，底下取证段咱们对着偏移核过。它们是启动文件给更大容量的 F103 型号多留的空中断槽，咱们这颗芯片的 43 个中断用不满这段表尾。向量表那一页咱们对着槽位再核一遍。

## 固件里的证据：处理函数的地址与向量表的开头

名单认完了，咱们把黄金模板固件请出来对一对。咱们拿 nm 命令带上 `--defined-only --numeric-sort` 参数，它就把固件里定义了的符号按地址排给咱们，咱们滤出处理函数：

```bash
.dsh/rewrite/tools/firmware_probe.sh nm --defined-only --numeric-sort | grep -i handler
```

nm 列出的处理函数行一共有 54 行，咱们挑要紧的三行贴出来：

```output
080001cc T SysTick_Handler
080001d4 W Reset_Handler
0800021c T Default_Handler
```

咱们读这三行，头一行的 `SysTick_Handler` 独自住在了 0x080001cc，`Reset_Handler` 的地址是 0x080001d4，剩下的 52 个处理函数全部挤在同一个地址 0x0800021c，上面站着的是 `Default_Handler`。

名字后头的字母有意思。字母 T 的意思是正文里定义的符号，字母 W 的意思是弱定义（weak），启动文件给每个处理函数都起了名又都指向 `Default_Handler`，您在 C 里写一个同名函数，链接器就拿您的换掉弱的。这套别名是怎么接上去的，向量表那一页咱们对着启动文件看全，处理函数在 C 里怎么写才站得住，用 C 写处理函数的那一页正面讲。这里咱们只请您带一件事往下走：现在这个固件里，任何一个咱们没写过的中断或故障来了，都逃不脱 `Default_Handler` 的死循环。

再看向量表开头的字节。objdump 命令把 `.isr_vector` 段原样倒给咱们：

```bash
.dsh/rewrite/tools/firmware_probe.sh objdump -s -j .isr_vector
```

```output
8000000 00500020 d5010008 1d020008 1d020008  .P. ............
8000010 1d020008 1d020008 1d020008 00000000  ................
8000020 00000000 00000000 00000000 1d020008  ................
8000030 1d020008 00000000 1d020008 cd010008  ................
8000040 1d020008 1d020008 1d020008 1d020008  ................
8000050 1d020008 1d020008 1d020008 1d020008  ................
8000060 1d020008 1d020008 1d020008 1d020008  ................
8000070 1d020008 1d020008 1d020008 1d020008  ................
8000080 1d020008 1d020008 1d020008 1d020008  ................
8000090 1d020008 1d020008 1d020008 1d020008  ................
80000a0 1d020008 1d020008 1d020008 1d020008  ................
80000b0 1d020008 1d020008 1d020008 1d020008  ................
80000c0 1d020008 1d020008 1d020008 1d020008  ................
80000d0 1d020008 1d020008 1d020008 1d020008  ................
80000e0 1d020008 1d020008 1d020008 00000000  ................
80000f0 00000000 00000000 00000000 00000000  ................
8000100 00000000 00000000 5ff808f1           ........_...
```

咱们按字挑几处认。小端序下的第一行开头（`00500020`）是 0x20005000，架构手册说向量表第 0 字存的是主栈指针的复位初值，C8T6 的 20 KB SRAM 顶正是这个地址<RefLink id="8" preview="ARM DDI 0403E.e, B1.5.3, Table B1-5：向量表第 0 字是 SP_main 的初值" />。接着的第二字（`d5010008`）展开是 0x080001d5，异常编号 1 的复位向量，nm 里 `Reset_Handler` 的住址是 0x080001d4，末位的 1 是 Thumb 位。架构手册要求向量表除第 0 字外每个字的最低位都要是 1，进异常时它填进 EPSR 的 T 位，要是哪个向量填了 0，处理函数的第一条指令就触发 INVSTATE 用法故障<RefLink id="9" preview="ARM DDI 0403E.e, B1.5.3：向量最低位必须为 1，否则进 INVSTATE UsageFault" />。咱们接着看偏移 0x1C 到 0x28 的四连 0，那是编号 7 到 10 的保留槽，偏移 0x34 的 0 是编号 13，跟咱们名单对得一个不差。偏移 0x3C 是编号 15 的 SysTick 向量，字 `cd010008` 咱们换算过来是 0x080001cd，nm 里那个独自住着的 `SysTick_Handler` 是咱们固件里真定义过的。整个段的长度是 0x10C 字节，跟启动文件里咱们数出来的 67 个 `.word` 一一对上了。

## 级别谁定的：架构定原则，ST 给这颗芯片配几位

判出手次序的原则，架构用一句话就定下来了，数值小的级别高。复位、NMI、HardFault 这三样是固定的 -3、-2、-1，永久开着的，软件碰不了它们。其余异常的级别归软件来配，咱们把它们写在系统控制空间（PPB 里那 1MB 的一组寄存器）里，可配的值从 0 起，所以固定负数永远压住一切可配的异常。同样挂着待处理标志的异常排在同一个级别上时，编号小的出手在前面。一个异常正在跑的时候，只有级别更高的能抢它<RefLink id="10" preview="ARM DDI 0403E.e, B1.5.4 Exception priorities and preemption" />。

可配的范围有多大，这是架构留给实现自己定的事。手册说支持的级别数是 8 到 256 之间的 2 的幂，字段一律是 8 位宽的，实现给得少就砍掉低位的几位<RefLink id="11" preview="ARM DDI 0403E.e, B1.5.4, Table B1-6：级别位数是 3 到 8 位的实现选项" />。Cortex-M3 的 NVIC 给这颗芯片配的是 4 位，级别一共给了 16 级，PM0056 写 IPR 寄存器的一节明说了 IPR0 到 IPR16 给每个中断的是 4 位的级别字段<RefLink id="15" preview="PM0056 Rev 7, 4.3.7 NVIC_IPRx：IPR0-IPR16 每个中断一个 4 位级别字段" />，这是 ST 的实现决定。这几个位怎么分组、怎么抢，[抢占与子级别](./05-priority)那一页咱们拿寄存器一条条验。

## 回到上一站那次故障：它在名单的哪一项上

咱们把上一站和这一页的线头接上。内存地图那一页读 0x10000000 报的 DataAccessFault，照 Cortex-M3 技术参考手册的分类，精确的总线访问错落在 BusFault 名下<RefLink id="12" preview="Cortex-M3 r1p1 TRM, ARM DDI 0337E, Table 5-1：Bus Fault 一栏写着 memory access fault，精确的同步报出" />。但是咱们看名单表，BusFault 的级别写着可配置，可配置的同时也意味着能被软件关掉，而这颗芯片复位之后它恰恰是关着的。管开关的寄存器叫 SHCSR（系统处理函数控制与状态寄存器），PM0056 给它的复位值是 0x00000000，三个故障的使能位全闭着，还明说了一句，系统处理函数被关闭时来了对应的故障，处理器就把它当硬故障对待了<RefLink id="13" preview="PM0056 Rev 7, 4.4.9 SCB_SHCSR：复位值 0x0000 0000，关闭的处理函数把故障当 hard fault" />。架构手册把同样的路数写成了通则，被禁掉的可配置故障发生时，异常的级别升级到 HardFault，处理器转而进入硬故障异常<RefLink id="14" preview="ARM DDI 0403E.e, B1.5.4 Priority escalation：被禁的故障升级为 HardFault" />。

所以上一站那个悬着的答案，咱们在这一页拿到了第一半：默认配置的芯片上读那个没登记的地址，处理器进入的是 HardFault 异常，跳向 HardFault 向量指向的处理函数。模拟器当时把压栈、取向量做全了，那两步正是异常进入的正戏，[向量表](./02-vector-table)和[硬件压栈](./03-hardware-stacking)两页咱们把它们分别看清楚。上一站还欠着的 lockup，名单里也埋着它的来历：HardFault 自己的级别是 -1，硬故障的处理函数要是自己又出了错，级别更低的异常救不了它，处理器就只能停摆等救了，手册给它起了个名字叫 lockup。取证那一页咱们把它跟故障寄存器一起验。

真板上的验证咱们不替您编，槽位就留在下面了。

::: details 实验记录（待补）
验证层：真正的开发板（咱们手里的 Blue Pill），接上了 ST-Link 之后咱们用调试器看。
要观察什么：咱们让程序去读一个保留地址（0x10000000），再看处理器进了哪个异常，读 IPSR 里的异常编号。
预期现象：咱们应当看到的异常编号是 3（HardFault），因为 BusFault 的使能位复位后是闭着的，故障升级成了 HardFault。
手册依据：PM0056 Rev 7 的 4.4.9（SCB_SHCSR 的复位值与关掉处理函数的后果），还有 ARM DDI 0403E.e 的 B1.5.4（级别升级的通则）。
记录：待填的模板，咱们还没在真正的开发板上跑过这一出。
:::

## 名单在手，下一页看每个入口住着谁

这一页咱们把打断处理器的事件认全了，编号 1 到 15 的十五个是内核异常，IRQ0 到 IRQ42 是这颗芯片的 43 个外设中断，级别高低的判法归架构定，Cortex-M3 给了 16 级可配。每个异常的向量是内存里的一个字，43 个名字对应的就是 43 个槽位，[向量表：每个入口住着谁](./02-vector-table)那一页把整张表摊开给咱们看，讲它的安放位置、搬家的可能，每个槽位出错时您会看到什么。

<ReferenceCard>
  <ReferenceItem
    id="1"
    author="Arm Limited"
    title="Armv7-M Architecture Reference Manual, ARM DDI 0403E.e"
    publisher="Arm"
    year="2021"
    chapter="B1.3.2 Exceptions"
    quotes="Exception behavior splits into two stages: Exception generation ... Exception pr …"
  />
  <ReferenceItem
    id="2"
    author="Arm Limited"
    title="Armv7-M Architecture Reference Manual, ARM DDI 0403E.e"
    publisher="Arm"
    year="2021"
    chapter="B1.3.2 Exceptions"
  />
  <ReferenceItem
    id="3"
    author="STMicroelectronics"
    title="PM0056: STM32F10x Cortex-M3 programming manual"
    publisher="ST"
    year="2018"
    chapter="2.3.1 Exception states"
  />
  <ReferenceItem
    id="4"
    author="Arm Limited"
    title="Armv7-M Architecture Reference Manual, ARM DDI 0403E.e"
    publisher="Arm"
    year="2021"
    chapter="B1.5.2, Table B1-4"
  />
  <ReferenceItem
    id="5"
    author="STMicroelectronics"
    title="PM0056: STM32F10x Cortex-M3 programming manual"
    publisher="ST"
    year="2018"
    chapter="2.3.2, Table 16"
    quotes="To simplify the software layer, the CMSIS only uses IRQ numbers and therefore us …"
  />
  <ReferenceItem
    id="6"
    author="STMicroelectronics"
    title="PM0056: STM32F10x Cortex-M3 programming manual"
    publisher="ST"
    year="2018"
    chapter="2.3.3 Exception handlers"
  />
  <ReferenceItem
    id="7"
    author="STMicroelectronics"
    title="STM32CubeF1, startup_stm32f103xb.s（CMSIS 设备模板）"
    publisher="ST"
    chapter="g_pfnVectors"
  />
  <ReferenceItem
    id="8"
    author="Arm Limited"
    title="Armv7-M Architecture Reference Manual, ARM DDI 0403E.e"
    publisher="Arm"
    year="2021"
    chapter="B1.5.3, Table B1-5"
  />
  <ReferenceItem
    id="9"
    author="Arm Limited"
    title="Armv7-M Architecture Reference Manual, ARM DDI 0403E.e"
    publisher="Arm"
    year="2021"
    chapter="B1.5.3"
  />
  <ReferenceItem
    id="10"
    author="Arm Limited"
    title="Armv7-M Architecture Reference Manual, ARM DDI 0403E.e"
    publisher="Arm"
    year="2021"
    chapter="B1.5.4"
  />
  <ReferenceItem
    id="11"
    author="Arm Limited"
    title="Armv7-M Architecture Reference Manual, ARM DDI 0403E.e"
    publisher="Arm"
    year="2021"
    chapter="B1.5.4, Table B1-6"
  />
  <ReferenceItem
    id="12"
    author="Arm Limited"
    title="Cortex-M3 r1p1 Technical Reference Manual, ARM DDI 0337E"
    publisher="Arm"
    year="2006"
    chapter="5.2, Table 5-1"
  />
  <ReferenceItem
    id="13"
    author="STMicroelectronics"
    title="PM0056: STM32F10x Cortex-M3 programming manual"
    publisher="ST"
    year="2018"
    chapter="4.4.9 SCB_SHCSR"
  />
  <ReferenceItem
    id="14"
    author="Arm Limited"
    title="Armv7-M Architecture Reference Manual, ARM DDI 0403E.e"
    publisher="Arm"
    year="2021"
    chapter="B1.5.4, Priority escalation"
  />
  <ReferenceItem
    id="15"
    author="STMicroelectronics"
    title="PM0056: STM32F10x Cortex-M3 programming manual"
    publisher="ST"
    year="2018"
    chapter="4.3.7 NVIC_IPRx"
    quotes="The IPR0-IPR16 registers provide a 4-bit priority field for each interrupt."
  />
</ReferenceCard>
