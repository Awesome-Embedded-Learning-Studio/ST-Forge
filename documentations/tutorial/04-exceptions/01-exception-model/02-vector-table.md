---
title: 向量表：每个入口住着谁
description: 异常号、向量表和入口地址怎样一一对应，表放在哪个地址，谁能把它搬走，ST 启动文件里的中断入口为什么和 ARM 手册的异常号表对不上号，咱们拿黄金模板固件的真跑输出逐项对一遍。
chapter: 4
order: 2
tags:
  - blue-pill
  - cortex-m3
  - interrupt
difficulty: intermediate
---

# 向量表：每个入口住着谁

上一页[数过的异常名单](./01-exception-list)把 NMI、HardFault、SysTick 和几十个外设中断数了一遍，不过的话，上一页结尾留给咱们的活是把整张表摊开。咱们这一页摆的就是向量表，异常号和入口地址之间的对应全靠它，表里的每个异常号都占一个词，词里存的就是处理函数的地址。咱们在内存系统一章留过一个没答的问题，问的是处理器读到没登记的地址之后会发生什么，取向量的这一半咱们在本页讲掉，压栈的一半留给下一页[硬件压了哪八个字](./03-hardware-stacking)。

## 表长什么样：一个号一个词

向量表的排法咱们一句话就能交代清楚，它是一张按异常号排序的地址表，第 0 号住在表头偏移 0 的地方，第 1 号住在偏移 4 的地方，往后的每个号都照这个规律加 4 字节。Armv7-M 架构手册把异常号和表项顺序的对应写成了正文，异常号决定入口在表里的位置<RefLink id="1" preview="ARM DDI 0403E.e, B1.5.3：异常号同时决定它在向量表里的条目顺序" />。

表头的两项有特殊的身份。第 0 号的位置存的主栈指针复位初值，函数地址要从第 1 号起才算数，第 1 号装的是复位向量，也就是咱们在[处理器站的单步表那一页](../../02-processor/01-programming-model/03-single-step)进过的 `Reset_Handler`。咱们第一次见表的时候它还是一排十六进制数，PM0056 的 2.3.4 节给出了带偏移的完整图，从偏移 0x0000 的初始 SP 值一路排到外设中断<RefLink id="2" preview="PM0056, 2.3.4：向量表含 SP 复位值与各异常处理函数起始地址，每个向量最低位必须是 1" />。

| 偏移 | 存的什么 | 咱们在哪见过它 |
| --- | --- | --- |
| 0x00 | 主栈指针初值 | 黄金模板里是 `0x20005000` |
| 0x04 | 复位向量 | [处理器站单步那一页](../../02-processor/01-programming-model/03-single-step)进过的 `Reset_Handler` |
| 0x08 | NMI（异常号 2） | 上一页的名单 |
| 0x0C | HardFault（异常号 3） | 上一页的名单 |
| 0x10–0x18 | MemManage、BusFault、UsageFault | 上一页的名单 |
| 0x2C | SVCall（异常号 11） | 上一页的名单 |
| 0x3C | SysTick（异常号 15） | 定时器那几页要靠它 |
| 0x40 起 | 外设中断，每号一项 | 本页往下对 |

偏移 0x40 起是外设中断的地盘。它们在 ARM 手册的异常号表里排第 16 号起的名字，统一的叫法叫外部中断，架构手册的写法是第 16+N 号对应第 N 个外部中断<RefLink id="1" preview="ARM DDI 0403E.e, B1.5.2 Table B1-4：外部中断 N 的异常号是 16+N" />。前 16 个号是内核自己的，16 往后才是芯片厂商接的线，咱们往下对 ST 的表时会用到这个分界。

## 表放在哪：复位时固定在 0 地址

咱们把表放在哪这个问题摆出来，架构手册给的答案短得可爱，复位之后向量表的基址由实现自己定，软件要找它或者搬它的话，咱们都得走向量表偏移寄存器（VTOR），表搬家时写的就是它<RefLink id="1" preview="ARM DDI 0403E.e, B1.5.3：复位时向量表基址初始化为 IMPLEMENTATION DEFINED 的地址" />。Cortex-M3 的实现把“实现自己定的地址”落在了 0x00000000 上，PM0056 的原话说系统复位时向量表固定在 0x00000000，想搬它的话得写 VTOR<RefLink id="2" preview="PM0056, 2.3.4：系统复位时向量表固定在 0x00000000" />。

咱们在[内存地图起点那一页](../../03-memory/01-memory-map/03-boot-window)已经看过 0 地址上为什么会有内容，BOOT0 接 0 的时候，0 地址上的读取落到的就是主 Flash，Flash 的头一个字 0x08000000 同时出现在两个地址上。所以烧进去的固件里，摆在 Flash 最前面的向量表正好能让处理器上电取向量时取到，中间省了搬运这一步。

“摆在 Flash 最前面”这个动作是链接脚本干的。咱们把黄金模板的链接脚本翻到相关的那一段：

```ld
  /* ── 中断向量表，必须放最前面 ── */
  .isr_vector :
  {
    KEEP(*(.isr_vector))
  } >FLASH
```

`.isr_vector` 这个输出段排在所有段的最前头，落在了 FLASH 地界的最前面，于是它从 Flash 的第一个字 0x08000000 开始排。`KEEP` 的用意是告诉链接器这个段别当垃圾回收掉，哪怕没有任何代码显式地引用它，表是给硬件读的，软件一次都不会真的引用它，不 KEEP 的话链接器会把它扔了，这一下咱们就得找半天原因。

启动文件那边跟这一段对上了号，咱们看表本身在汇编源文件里就是一个叫 `g_pfnVectors` 的对象，住在同名的小节里：

```asm
  .section .isr_vector,"a",%progbits
  .type g_pfnVectors, %object
g_pfnVectors:
  .word _estack
  .word Reset_Handler
  .word NMI_Handler
  .word HardFault_Handler
  ...
```

咱们逐项看 `.word` 做的事，它就是往表里填一个 32 位的字。第一项 `_estack` 是链接脚本算出来的栈顶，第二项往后填的全是函数名，汇编器把它们换成各自的地址。

## 电脑上真对一遍：表和文件逐项对上

光读源码咱们不放心，咱们拿黄金模板固件把表真正倒出来看。`.isr_vector` 这一段的内容，咱们用 `objdump -s` 就能整个倒出来：

```bash
.dsh/rewrite/tools/firmware_probe.sh objdump -s -j .isr_vector
```

```output
/home/charliechen/ST-forge/.dsh/rewrite/firmware/build/STM32F1.elf:     file format elf32-littlearm

Contents of section .isr_vector:
 8000000 00500020 d5010008 1d020008 1d020008  .P. ............
 8000010 1d020008 1d020008 1d020008 00000000  ................
 8000020 00000000 00000000 00000000 1d020008  ................
 8000030 1d020008 00000000 1d020008 cd010008  ................
 8000040 1d020008 1d020008 1d020008 1d020008  ................
  ...
 8000100 00000000 00000000 5ff808f1           ........_...
```

咱们按小端把头几个词读出来对号。第 0 词 `0x20005000` 是链接脚本定的栈顶，第 1 词装的才是复位向量 `0x080001d5`，末位的 1 是什么意思，[处理器站讲 xPSR 与 Thumb 位的那一页](../../02-processor/01-programming-model/05-xpsr-and-thumb)已经讲过了，硬件在装 PC 之前剥掉了末位，剩下的 `0x080001d4` 正是 nm 报的 `Reset_Handler` 地址。咱们接着读第 2 词到第 6 词，它们装的 `0x0800021d` 是 NMI、HardFault、MemManage、BusFault、UsageFault 五个入口的地址，剥掉末位以后的地址全都是同一个 `0x0800021c`。偏移 0x1C 到 0x28 的四个词和偏移 0x34 的词是 `0x00000000`，手册里它们标的名字是保留，ST 的启动文件里填的也是字面量 0。偏移 0x40 起的一排 `0x0800021d` 是外设中断的入口，同样全落在了 `0x0800021c`。

表的长度为什么是 0x10C 字节，咱们也数一下。F103xB 这颗芯片的外设中断从 WWDG 排到 USBWakeUp，一共排了 43 个，加上前 16 个内核项的话是 59 个词，启动文件在表尾又垫了七个空的 `.word 0` 和一个 `BootRAM`，凑成了 67 个词，67 乘 4 得出来的正是 0x10C。最后一项 `0xF108F85F` 装的是 ST 留的一条跳板指令的编码，没装函数地址，ST 在源码注释里交代过它服务于从 RAM 启动的玩法，咱们日常用不到，认得出它是垫尾就行了。

::: warning 表项是 0 不代表这个号不存在
偏移 0x1C 到 0x28、0x34 这几处填的 0 意思是“这个位置没有入口”，它们对应的异常号要么保留，要么只给调试器用。咱们真触发不了它们，也就无所谓入口里装的是什么。但外设中断要是没使能就来了，或者表被搬坏了一个词，处理器照样按号取地址往里跳，跳到 0 地址上就是 HardFault，这个连锁咱们在下一页讲压栈时接上。
:::

## 两张表：ARM 的异常号和 ST 的排法不是同一张

这一页要点明的就一件事，ST 启动文件里中断入口的填法，和 ARM 手册的异常号表，是两张不同的表。对不上号是正常的，因为它们各自回答不同的问题。咱们把话说回来，ARM 的异常号表只规定了前 16 号归内核、从第 16+N 号起是外部中断，至于第 N 个外部中断接的是看门狗还是串口，ARM 的手册不管，接线的自由留给芯片厂商。

ST 把这 43 根线接好了以后，在 RM0008（ST 的 STM32F10x 参考手册）的 10.1.2 节给了自己的表，WWDG 占了位置 0，PVD 占了位置 1，USART1 占了位置 37，一格一格排到了 USBWakeUp 的位置 42<RefLink id="3" preview="RM0008, 10.1.2 Table 63：F103 的中断与异常向量表，位置 0 到 42 是外设中断" />。所以同一个 WWDG，ARM 那边的叫法是异常号 16，ST 这边的叫法是中断号 0，它落在了向量表偏移 0x40 上，三个数说的是同一个入口，换算的办法咱们只有一条要记，要记的式子是偏移 = 4 ×（16 + ST 中断号）。

咱们拿真实文件把换算验一遍。CMSIS 的设备头文件把这 43 个号编成了枚举：

```c
  WWDG_IRQn                   = 0,      /*!< Window WatchDog Interrupt                            */
  PVD_IRQn                    = 1,      /*!< PVD through EXTI Line detection Interrupt            */
  TAMPER_IRQn                 = 2,      /*!< Tamper Interrupt                                     */
```

启动文件里 `WWDG_IRQHandler` 排在 `SysTick_Handler` 后面的第一个，按换算它该住的偏移是 0x40。咱们回看 `objdump -s` 的输出，偏移 0x40 的词 `1d020008` 按小端读出的就是 `0x0800021d`，剥掉末位得到了 `0x0800021c`，对上了。后面的每一项您都能拿换算式逐个验，比如 USART1 在 ST 的表里是位置 37，它该住的偏移就是 4 × 53 = 0xD4，咱们在输出里数到 0xD4 那一行就能核上。

## 入口里是什么：weak 别名和一个自旋

刚才那排 `0x0800021d` 说明四十多个中断入口此刻全是同一个地址，咱们看得出这是启动文件刻意安排的。ST 的做法是把每个入口名都声明成 weak（弱符号，别处给了真身就让位），再用 `.thumb_set` 把它设成 `Default_Handler` 的别名：

```asm
  .weak NMI_Handler
  .thumb_set NMI_Handler,Default_Handler

  .weak HardFault_Handler
  .thumb_set HardFault_Handler,Default_Handler
```

它的本体就两行，咱们一眼能认出是原地打转的死循环：

```asm
Default_Handler:
Infinite_Loop:
  b Infinite_Loop
```

咱们用 `nm` 的输出直接看这批别名，看到的是它们全都同址：

```bash
.dsh/rewrite/tools/firmware_probe.sh nm
```

```output
080001cc T SysTick_Handler
080001d4 W Reset_Handler
0800021c T Default_Handler
0800021c W BusFault_Handler
0800021c W DebugMon_Handler
0800021c W HardFault_Handler
0800021c W MemManage_Handler
0800021c W NMI_Handler
0800021c W PendSV_Handler
0800021c W SVC_Handler
0800021c W UsageFault_Handler
```

带 `W` 的全是 weak 别名，地址清一色 `0x0800021c`。咱们再把 `0x0800021c` 上的指令反出来看它在干什么。这里有个小插曲要交代给您，咱们拿 `objdump -d --disassemble=Default_Handler` 在这个 ELF 上反不出内容，因为它是个 weak 的别名，objdump 按 `ADC1_2_IRQHandler` 这个最后定义的名字来认这个地址，指定函数名的办法落了空。咱们换成地址范围反就没问题：

```bash
.dsh/rewrite/tools/firmware_probe.sh objdump -d --start-address=0x0800021c --stop-address=0x08000220
```

```output
/home/charliechen/ST-forge/.dsh/rewrite/firmware/build/STM32F1.elf:     file format elf32-littlearm


Disassembly of section .text:

0800021c <ADC1_2_IRQHandler>:
 800021c:	e7fe      	b.n	800021c <ADC1_2_IRQHandler>
	...
```

字节 `e7fe` 翻译过来的意思就是“跳回自己”，标签名显示成哪个中断的名字都无所谓，反出来的字节一样，因为四十几名字共享的是同一份机器码。任何没被咱们实现的中断真来了，处理器就卡在了这个循环里，寄存器的现场还都在，这正是调试器接手的好位置。SysTick 的情形是个反例，它的 `T` 说明有真身，地址 `0x080001cc`，HAL 库给它写了真正的处理函数，到本站后面 SysTick 那一章讲 HAL_InitTick 到 HAL_Delay 的那几页，咱们再看它的心跳。

向量表项末位那个 1 的来源，咱们在这一页补齐。[处理器站讲 xPSR 与 Thumb 位的那一页](../../02-processor/01-programming-model/05-xpsr-and-thumb)说过向量表项末位必须是 1，架构手册里给的理由写得很直白，异常进入的时候硬件把表项装给了 PC，表项的末位决定 EPSR（执行程序状态寄存器，T 位住在它 bit24 的那个视图）的 T 位，表项末位是 0 的话第一条指令就会触发 UsageFault<RefLink id="1" preview="ARM DDI 0403E.e, B1.5.3：所有表项 bit[0] 必须为 1，它决定异常进入时的 EPSR.T" />。ST 的启动文件里一个 `.thumb_func` 都没有，末位的 1 照样出现在表里。它的来源咱们做了个小实验验证：这个文件开头声明了 `.thumb`，整个文件都是按 Thumb 汇编的，函数符号带 `.type ..., %function` 标注的话，就够让汇编器在符号表里把末位 1 标上了，`.thumb_func` 只是逐个标注的显式写法：

```bash
arm-none-eabi-as -mcpu=cortex-m3 t.s -o t.o && arm-none-eabi-nm t.o && arm-none-eabi-readelf -s t.o | grep FUNC
```

```output
         U _start
00000000 t hdl
00000002 t hdl2
     4: 00000001     0 FUNC    LOCAL  DEFAULT    1 hdl
     6: 00000003     0 FUNC    LOCAL  DEFAULT    1 hdl2
```

咱们看得出末位 1 记在符号属性里，`nm` 看到的 `hdl` 是偶地址，`readelf` 的符号表项里同一个符号却是 `0x00000001`，链接器落重定位时把它补进了表项。实验用的源文件留在 `.dsh/rewrite/scratch/02-vector-table/` 里，您想复看随时能翻。

## 谁能搬它：VTOR

咱们接着看谁能搬它。复位时表在 0 地址，不代表它就永远待在了那里。架构手册给了一个专门的寄存器，向量表偏移寄存器 VTOR 的地址是 0xE000ED08，它的 TBLOFF 字段存着向量表地址的第 7 位往上的那些位，低 7 位是恒为 0 的保留位<RefLink id="4" preview="ARM DDI 0403E.e, B3.2.5：VTOR 的 TBLOFF 字段是向量表地址的 bits[31:7]，低 7 位保留" />。从这里咱们能读出表基址必须 128 字节对齐，这是手册的另一条要求，表的自然对齐值要大于等于支持的异常数乘 4、且最少 128 字节<RefLink id="1" preview="ARM DDI 0403E.e, B1.5.3：向量表按 2 的幂自然对齐，最小 128 字节" />。

Cortex-M3 这个实现把 VTOR 又裁了一刀。PM0056 的 4.4.4 节给了 F103 实际有效的位，TBLOFF 只有第 9 位往上的位有意义，偏移必须对齐到 128 个字的边界上，第 29 位当的是选代码区还是 SRAM 区的开关，平时写 0 就落在了代码区<RefLink id="5" preview="PM0056, 4.4.4 SCB_VTOR：TBLOFF bits[29:9]，bit29 选代码区或 SRAM 区" />。它的复位值是 0，咱们平时从来没碰过它，表就安安分分待在 0 地址映射的 Flash 头上。要搬它的场合也确实存在，比如咱们把固件复制到 SRAM 里跑，SRAM 的本体挂在 0x20000000，硬件取向量的固定 0 地址够不着它，这时咱们就得写 VTOR 把基址改过去，咱们在[启动窗口那一页](../../03-memory/01-memory-map/03-boot-window)提过这个安排。搬表有一个咱们要守的次序，PM0056 提醒过咱们，新表的全部入口，包括各故障处理、NMI 和所有已使能的中断，都得填好了才能改 VTOR，改到一半的表被异常命中，取到的就是个半成品地址<RefLink id="2" preview="PM0056：改 VTOR 之前确保新表的故障、NMI 与已使能异常入口都已完成设置" />。

::: details 实验记录（待补）
验证层：真板（咱们手里的 Blue Pill，读寄存器用调试器就行了）。
要观察什么：咱们往 VTOR（0xE000ED08）写一个 SRAM 里的表基址，再触发一个已使能的中断。
预期现象：咱们应当在 SRAM 里的新表对应偏移处看到取向量，若新表的入口没填好，就应当落进了 HardFault。
手册依据：PM0056 的 2.3.4 与 4.4.4，写明了复位后表固定在 0 地址，改基址要写的寄存器是 VTOR，而且新表得填好了才能改。
记录：待填的模板，咱们还没在开发板上验证过。
:::

<ReferenceCard>
  <ReferenceItem
    id="1"
    author="Arm Limited"
    title="Armv7-M Architecture Reference Manual, ARM DDI 0403E.e"
    publisher="Arm"
    year="2018"
    chapter="B1.5.2、B1.5.3"
    quotes="The exception number, defined in Table B1-4, also defines the order of entries in the vector table || All other entries must have bit[0] set to 1, because this bit defines the EPSR.T bit on exception entry"
  />
  <ReferenceItem
    id="2"
    author="STMicroelectronics"
    title="PM0056: STM32F10x Cortex-M3 programming manual"
    publisher="ST"
    year="2018"
    chapter="2.3.4"
    quotes="On system reset, the vector table is fixed at address 0x00000000. Privileged software can write to the VTOR to relocate the vector table"
  />
  <ReferenceItem
    id="3"
    author="STMicroelectronics"
    title="RM0008: STM32F101xx, STM32F102xx, STM32F103xx, STM32F105xx and STM32F107xx reference manual"
    publisher="ST"
    year="2018"
    chapter="10.1.2 Table 63"
  />
  <ReferenceItem
    id="4"
    author="Arm Limited"
    title="Armv7-M Architecture Reference Manual, ARM DDI 0403E.e"
    publisher="Arm"
    year="2018"
    chapter="B3.2.5"
    quotes="TBLOFF, bits[31:7] — Bits[31:7] of the vector table address"
  />
  <ReferenceItem
    id="5"
    author="STMicroelectronics"
    title="PM0056: STM32F10x Cortex-M3 programming manual"
    publisher="ST"
    year="2018"
    chapter="4.4.4"
    quotes="Bits 29:9 TBLOFF[29:9]: Vector table base offset field. The minimum alignment is 128 words"
  />
</ReferenceCard>
