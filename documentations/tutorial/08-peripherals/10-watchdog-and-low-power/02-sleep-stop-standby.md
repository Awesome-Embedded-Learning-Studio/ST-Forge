---
title: 睡眠、停止与待机
description: 咱们把三种低功耗模式讲明白：各自关掉了什么，靠什么醒过来，醒来以后时钟和寄存器变成什么状态。
chapter: 8
order: 2
tags:
  - blue-pill
  - power
difficulty: intermediate
---

# 睡眠、停止与待机

上一页讲复位标志的时候，清单里的低功耗管理复位咱们留了尾巴，这一页咱们接着补，也是本章的收尾。这一章是外设站的选读章，您把必读的五站走完之后，跳过了也不耽误主线。动手之前建议您把[启动站讲时钟源的那一页](../../05-boot-and-clock/02-clock-tree/01-clock-sources)过一遍，因为三种模式的差别全在哪些时钟还活着的问题上。

这一页咱们回答三个问题，每种模式关掉了什么，醒的时候靠什么，您醒来以后看到的时钟和寄存器是什么状态。板子的现象咱们留在了实验槽位里，没在开发板上量过的地方，正文只写手册和数据手册里的话。

## 进睡态的那条指令：WFI

三种低功耗模式的进场共用一条指令。Arm 的架构手册给了 WFI（等待中断）这样的指令，手册把它叫作提示性的指令，意思是处理器收到咱们的请求之后把自己挂起了，等一次中断或事件来了再继续<RefLink id="1" preview="Armv7-M ARM (DDI 0403E.e), B1.5.17" />。挂起的省电效果和醒来速度，架构层面是不管的，交给了芯片厂商。架构手册在同一节里还给了 WFE（等待事件），咱们拿它和 WFI 当一对记，进场的动作一样，醒来的路就不同了。它睡下之前会查一眼自己的事件寄存器，咱们要是提前让它记下了一次事件，那它压根就不睡了，咱们会看到它把记录清掉，接着又往下跑了。寄存器里没有记录的话，它才真的睡下来等事件<RefLink id="1" preview="Armv7-M ARM (DDI 0403E.e), B1.5.17 与 A7.7.261" />。所以 ST 在 F103 上做了三层睡法让咱们挑，深浅由两个开关的组合定下来。

第一个开关是内核系统控制寄存器 SCR（地址 0xE000ED10）里的 SLEEPDEEP 位，它占的是第 2 位。咱们把它保持成 0 的时候处理器进浅睡，把它置成 1 进的就是深睡<RefLink id="1" preview="Armv7-M ARM (DDI 0403E.e), B3.2.7" />。第二个开关在 PWR 外设的电源控制寄存器 PWR_CR（基地址 0x40007000）里，它的第 1 位叫 PDDS（power down deepsleep），它决定的是深睡之后掉到哪一层，PDDS 是 0 的时候进的是停止模式，置成 1 进的就是待机模式<RefLink id="2" preview="RM0008 Rev 21, 5.4.1" />。所以三个模式就是两个位的三种摆法，SLEEPDEEP 为 0 的时候是睡眠，SLEEPDEEP 为 1 而 PDDS 为 0 的时候是停止，两个都置 1 进的就是待机。RM0008 的表 11 把这套对应关系列成了低功耗模式总表<RefLink id="3" preview="RM0008 Rev 21, 5.3 表 11" />。

CMSIS 头文件把 WFI 做成了一个宏，展开出来的是一行内联汇编，咱们读到的原文是这样的：

```c
#define __WFI()                             __ASM volatile ("wfi")
```

咱们翻到 `third_party/STM32CubeF1/Drivers/CMSIS/Include/cmsis_gcc.h` 的第 842 行找到了出处。HAL 那几个进睡函数最后也都落到它的身上，所以不管您走不走 HAL，进场动作也就是一条 WFI 指令了。

## 睡眠：只关 CPU 的钟

睡眠模式是三层里最浅的。咱们执行 WFI 的时候让 SLEEPDEEP 保持 0，内核就只把自己的时钟关掉，NVIC、SysTick 这些内核外设和所有 APB、AHB 外设都还在照常地跑，1.8 V 电压域的时钟一个都没停，调压器也还留在正常的档位上<RefLink id="3" preview="RM0008 Rev 21, 5.3.3" />。

因为它只关了 CPU，所以醒得也最快，付出的代价也最小。要是您用 WFI 进场的话，任何被 NVIC 认了的中断都能把它叫醒，醒来之后程序从中断的入口进去，回来接着 WFI 的下一条跑，时钟源是一点没动的，之前配好的 PLL 还是 PLL。数据手册量出来的唤醒时间典型值只有 1.8 微秒，是三层里最短的<RefLink id="7" preview="DS5319 Rev 20, 5.3.7 表 26" />。电流的数咱们也翻了，数据手册的表 18 列的是睡眠模式跑着代码的典型值，64 MHz 全外设开的时候是 12.3 mA，全外设都关了的时候是 4.4 mA，您拿它和停止模式的微安级一比就知道，睡眠省下来的是空转的算力，省不出待机的量级<RefLink id="8" preview="DS5319 Rev 20, 5.3.5 表 18：64 MHz 全外设开 12.3 mA，全外设关 4.4 mA" />。它还有个叫睡眠即出的变体，把 SCR 的 SLEEPONEXIT 位置 1，处理器从中断服务函数返回的时候直接又睡回去了，中断驱动的程序用它省掉主循环里的空转<RefLink id="3" preview="RM0008 Rev 21, 5.3.3 表 13" />。

写法上就是主循环里的一行 `__WFI()`，别的什么都不用配。咱们反汇编后面那版代码的时候，0x8000124 这个地址处的一行 `bf30 wfi` 就是它。

## 停止：钟全停，内容全留

停止模式的进场要把 SLEEPDEEP 置 1，把 PWR_CR 的 PDDS 清 0，然后咱们执行 WFI。这一下咱们关掉的就多了：1.8 V 电压域里的所有时钟全停，PLL、HSI、HSE 三个振荡器也全关了，调压器可以留在正常的档，也可以切到低功耗的档位，档位由 PWR_CR 第 0 位的 LPDS 定<RefLink id="4" preview="RM0008 Rev 21, 5.3.4 表 14" />。调压器切到低功耗的档位更省电，但醒来的时候要多花一段启动的时间，RM0008 写明了这是一笔省电和唤醒速度的交换。

咱们停在停止模式里，SRAM 的内容和全部寄存器的值都还在，I/O 引脚保持着进场前的电平。这是它最值钱的性质：程序醒来了之后就接着原地往下跑，变量都还留了下来。数据手册给的典型电流，调压器留在正常档的时候是 24 微安（3.3 V），切到低功耗的档位就降到 14 微安，如果您开着独立看门狗，LSI 振荡器的供电也省不掉，典型的电流要再加 3.4 微安<RefLink id="8" preview="DS5319 Rev 20, 5.3.5 表 16" />。

它的唤醒源是任意一条 EXTI 线。配置成中断方式的线走中断唤醒，配置成事件方式的线走事件唤醒，前提是咱们已经把它在 EXTI 寄存器里配好了<RefLink id="4" />。Blue Pill 蓝板上的 PA0 就是 WKUP 引脚，把 PWR_CSR 的 EWUP 位置 1 之后，它就被硬件强制成了输入下拉，上升沿来的时候就能叫醒它<RefLink id="6" preview="RM0008 Rev 21, 5.4.2" />。EWUP 的用法手册只写到了待机唤醒上。唤醒停止模式的时候呢，咱们按表 14 推一下：PA0 本来就是 EXTI 线 0，咱们把它配成中断或事件的方式就能叫醒停止模式，EWUP 位在唤醒停止的场合用不上。

有两个容易踩中的细节，RM0008 都用原文写明了。进场之前要做的第一件事，是咱们把所有 EXTI 挂起位、外设中断挂起位和 RTC（实时时钟）闹钟标志都清掉，否则进场流程就被忽略掉了，程序就往下继续跑了，芯片其实根本没睡。而醒来以后系统时钟自动切回了 HSI，不管您进场前跑的是不是 PLL，HSE 和 PLL 都得重新配好了，想要 64 MHz 的话，就得把启动站的时钟配置流程再做一遍<RefLink id="4" preview="RM0008 Rev 21, 5.3.4" />。调试器这边也有一句要提醒的，按默认的配置，芯片进了停止或待机模式之后调试连接就断了，想边睡边调试的话，得开 DBGMCU_CR 里对应的配置位<RefLink id="4" preview="RM0008 Rev 21, 5.3.5 与 31.16.1" />。

::: warning
您醒来以后看到的系统时钟是 HSI，进场前配的 PLL 已经停了。不重新配时钟就往下跑的话，串口的波特率、延时函数全都会错，您看到的多半是睡着前一切正常、醒来之后乱码或者慢得离谱的现象。所以醒来的第一件事，就是把 64 MHz 的时钟配回来。
:::

## 待机：1.8 V 电压域断电

待机是最深的一层，省电省到了把 1.8 V 电压域整个断电。进场咱们把 PDDS 和 SLEEPDEEP 都置 1，顺手清了 WUF 唤醒标志，然后咱们执行 WFI。这时候调压器直接关掉了，PLL、HSI、HSE 也全停了，SRAM 和寄存器的内容全部丢失，只有后备域和待机电路里的东西还留着，后备域里 RTC 和后备寄存器的写保护开关，[备份寄存器与 RTC 那一页](../08-flash-and-backup/03-backup-registers-and-rtc)咱们碰过了<RefLink id="5" preview="RM0008 Rev 21, 5.3.5 表 15" />。I/O 引脚全部变成了高阻态，例外的是三个脚：NRST 复位脚，配成防拆用的 TAMPER 脚，加一个使能了的 WKUP 脚<RefLink id="5" />。3.3 V 下典型的电流是 2 微安（LSI 和 RTC 都不开的时候），是三层的底<RefLink id="8" />。

因为 SRAM 和寄存器都没了，待机的唤醒方式就不再是“接着跑”，而是“复位重来”。能把它叫醒的只有四样东西：WKUP 引脚的上升沿，RTC 闹钟的上升沿，NRST 引脚上的外部复位，还有 IWDG 看门狗的复位<RefLink id="5" />。您注意清单里没有普通 EXTI 线也没有 SysTick，随便哪条线都能醒的做法在待机这里不成立。醒来以后程序走一遍和复位完全相同的流程，采样了启动引脚，取了向量表，从复位服务函数的地方开始跑。芯片自己是知道的，它在 PWR_CSR 里留了 SBF 标志（第 1 位），咱们读到 1 就说明刚才在待机里待过。清掉它的路只有两条，您要么等一次上电复位或掉电复位，要么就自己往 PWR_CR 的 CSBF 位写 1。WUF 标志（第 0 位）就不一样了，系统复位、硬件自己或者咱们写 PWR_CR 的 CWUF 位都能把它清掉，它记下的是唤醒事件来自 WKUP 脚还是 RTC 闹钟<RefLink id="6" />。数据手册量出来的待机唤醒时间典型是 50 微秒。表 26 的脚注写明了测量的口径，这个数到的是用户应用代码读出第一条指令的那一刻。RM0008 的表 15 把同一段延迟叫作复位阶段，两本手册的口径不完全一样，咱们贴着数据手册的脚注来用它<RefLink id="7" />。

三种模式咱们摆在一张表里，数据全部取自手册的原文，出处一列写到了小节：

| | 睡眠 | 停止 | 待机 |
| --- | --- | --- | --- |
| 进场条件 | SLEEPDEEP=0，WFI 或 WFE | SLEEPDEEP=1，PDDS=0，WFI 或 WFE | SLEEPDEEP=1，PDDS=1，清 WUF，WFI 或 WFE |
| 关掉什么 | 只关 CPU 时钟 | 1.8 V 域时钟全停，PLL、HSI、HSE 关，调压器可切低功耗档 | 调压器关断，1.8 V 域断电，PLL、HSI、HSE 关 |
| SRAM 与寄存器 | 全保留 | 全保留 | 全丢，后备域除外 |
| I/O 引脚 | 保持原状态 | 保持原状态 | 高阻，NRST、TAMPER、WKUP 除外 |
| 唤醒源 | 任意 NVIC 认了的中断或事件 | 任意 EXTI 线（中断或事件方式） | WKUP 上升沿、RTC 闹钟、NRST、IWDG 复位 |
| 醒来后系统时钟 | 进场前的原钟 | 切回 HSI，要重新配 PLL | 走复位流程重新启动 |
| 唤醒时间（典型） | 1.8 µs | 3.6 µs（正常档）或 5.4 µs（低功耗档） | 50 µs |
| 典型电流 | 12.3 mA（64 MHz 全外设开）到 4.4 mA（全外设关） | 24 µA（正常档）或 14 µA（低功耗档），3.3 V | 2 µA（3.3 V，LSI 与 RTC 全关） |
| 出处 | RM0008 5.3.3，DS5319 5.3.5 表 18、5.3.7 表 26 | RM0008 5.3.4 与表 14，DS5319 5.3.5 表 16、5.3.7 表 26 | RM0008 5.3.5 与表 15，DS5319 5.3.5 表 16、5.3.7 表 26 |

待机一栏的电流还有个上限要说清。2 微安是低速振荡器和 RTC 都关着的时候的数，您要把 RTC 开起来（它走的是 LSI 那个低速振荡器），表 16 给的典型值就是 3.2 微安了，不过这个数呢，要您把独立看门狗关着才成立。表里另外还摆了一行 1.4 微安，咱们要注意它取的呢是后备域走 VBAT 引脚供电的电流，而不是待机模式 IDD 那一栏的数，所以您别把它往 2 微安上加<RefLink id="8" />。

::: details 实验记录（待补）
验证层：真板（咱们手里的开发板，把万用表或电流表串进 3.3 V 的供电回路里量）。
要观察的是同一块板分别在睡眠、停止、待机三种模式下的电流，咱们轮流读电流表的读数。
预期现象是三个读数从毫安级一路降到了微安级，睡眠对照表 18 的 64 MHz 档（全外设开 12.3 mA），停止对应 24 或 14 微安的档，待机对应 2 微安的档，咱们对照的是数据手册的典型值。停止模式要量出来的数有两个，调压器的正常档和低功耗档各量一次。
手册依据：DS5319 Rev 20 的 5.3.5 节，表 16（停止与待机的典型电流）与表 18（睡眠的电流），唤醒时间的表 26 在 5.3.7 节。
记录：待填的模板，咱们还没在开发板上量过。
:::

## 一版能编过的进场代码

三个模式的进入动作用寄存器写出来其实很短，咱们把它们凑成一个 main 编了一版，只做了编译，烧录的事留给了真板。代码放在了 `.dsh/rewrite/scratch/02-sleep-stop-standby/main.c`，编译的命令和输出原样贴在下面：

```bash
cd /home/charliechen/ST-forge/.dsh/rewrite/scratch/02-sleep-stop-standby
D=../../../third_party/STM32CubeF1/Drivers
arm-none-eabi-gcc -mcpu=cortex-m3 -mthumb -O2 -Wall -ffunction-sections \
  -fdata-sections -DSTM32F103xB -DUSE_HAL_DRIVER \
  -I. -I$D/CMSIS/Include -I$D/CMSIS/Device/ST/STM32F1xx/Include \
  -I$D/STM32F1xx_HAL_Driver/Inc -c main.c -o main.o
arm-none-eabi-gcc -mcpu=cortex-m3 -mthumb \
  -T STM32F103C8TX_FLASH.ld -nostartfiles -specs=nano.specs \
  -specs=nosys.specs -Wl,--gc-sections \
  main.o startup.o system.o init.o -o pwr.elf
arm-none-eabi-size --format=berkeley pwr.elf
```

```output
   text	   data	    bss	    dec	    hex	filename
    604	      0	      0	    604	    25c	pwr.elf
```

`init.o` 里只有咱们补的一行 `void _init(void) {}`，是给 newlib 的 `__libc_init_array` 用的空钩子。main 里的关键段落是这样，进场三件套三种模式咱们各来了一遍，下面是停止和待机的两段：

```c
/* 2) Stop：LPDS=1、PDDS=0、SLEEPDEEP=1、WFI，醒来重新配时钟（头一行先开 PWR 的钟，略） */
PWR->CR |= PWR_CR_LPDS;
PWR->CR &= ~PWR_CR_PDDS;
SCB->SCR |= SCB_SCR_SLEEPDEEP_Msk;
__WFI();
SCB->SCR &= ~SCB_SCR_SLEEPDEEP_Msk;
clock_setup();

/* 3) Standby：清 WUF、PDDS=1、SLEEPDEEP=1、WFI，醒来等于复位 */
PWR->CR |= PWR_CR_CWUF;
PWR->CR |= PWR_CR_PDDS;
SCB->SCR |= SCB_SCR_SLEEPDEEP_Msk;
__WFI();
```

编出来的指令咱们拿探针脚本反汇编核对了一遍，进场动作就都在里面了：

```bash
cd /home/charliechen/ST-forge/.dsh/rewrite/scratch/02-sleep-stop-standby
arm-none-eabi-objdump -d --disassemble=main pwr.elf
```

```output
 8000144:	6911      	ldr	r1, [r2, #16]
 8000146:	f041 0104 	orr.w	r1, r1, #4
 800014a:	6111      	str	r1, [r2, #16]
 800014c:	bf30      	wfi
 800014e:	6911      	ldr	r1, [r2, #16]
 8000150:	f021 0104 	bic.w	r1, r1, #4
 8000154:	6111      	str	r1, [r2, #16]
 80001ac:	bf30      	wfi
 80001ae:	e7fe      	b.n	80001ae <main+0xa2>
 80001b8:	e000ed00 	.word	0xe000ed00
 80001bc:	40007000 	.word	0x40007000
```

读法给您：内核系统控制块的基地址是 0xe000ed00，加偏移 0x10 落的就是 SCR，`orr.w r1, r1, #4` 把第 2 位的 SLEEPDEEP 置了起来，跟着的 `bf30 wfi` 就是停止模式的进场，醒来之后的第一条指令把 SLEEPDEEP 再清掉。末尾的两个字面量，一个是 SCR 所在的 0xE000ED10 一带，另一个是 PWR 外设的基地址。睡眠模式的那次进场在更前面的 0x8000124 处，不在上面这段的截取里，什么都不配直接 WFI。最后的 `e7fe b.n` 是死循环，因为从待机的 WFI 里醒来的唯一方式是复位，那行代码等不到执行的机会。

走 HAL 的话，进场动作被包在了两个函数里，咱们要找的源码在 `third_party/STM32CubeF1/Drivers/STM32F1xx_HAL_Driver/Src/stm32f1xx_hal_pwr.c`。咱们读了 `HAL_PWR_EnterSTOPMode`（第 462 行起）和 `HAL_PWR_EnterSTANDBYMode`（第 502 行起），里面做的和上面寄存器版一模一样：前者清了 PDDS，按参数摆 LPDS 的档，置了 SLEEPDEEP，执行了 WFI，醒来再把 SLEEPDEEP 清了。后者把 PDDS 和 SLEEPDEEP 都置了就执行 WFI，没有返回的路径，因为醒回来的方式就是复位。项目的黄金模板里没用到它们，链接器的垃圾回收把 HAL 进睡的两个函数丢掉了，所以才有咱们自己编的一版。

## 醒来以后查什么

停止模式和待机模式醒来之后的第一件事不一样，咱们分开收。从停止模式醒来的话，时钟切回了 HSI，第一件事就是把 64 MHz 的时钟配回来，scratch 版里的 `clock_setup` 干的就是这个活：开了 PLL，等锁定了，切了系统时钟，四个寄存器动作在[启动站配 PLL 的那一页](../../05-boot-and-clock/02-clock-tree/02-pll-and-sysclk)都讲过了。从待机模式醒来的话，程序又从复位向量重新起步了，第一件事是查 PWR_CSR 的 SBF，把这一趟的来历和普通上电区分开，读完之后顺手写 CSBF 清了它<RefLink id="6" />。

RTC 的自动唤醒路子（EXTI 线 17 配上升沿，让 RTC 闹钟定期叫醒停止或待机里的芯片）RM0008 在 5.3.6 节给了完整的条件清单，这一页咱们不展开，因为蓝板上要用它的话，得过后备域写保护和 RTC 配置的两道关，那是[备份寄存器与 RTC 那一页](../08-flash-and-backup/03-backup-registers-and-rtc)讲的内容。

到了这里，本章的正文就都走完了：上一页讲的是谁来救活死的程序，这一页讲的是怎么让活着的程序少耗电。下一站的视角换到了操作系统上，咱们把这几站攒出来的中断、SysTick 和内存布局放回操作系统里看，为什么调度器要靠 SysTick 的中断驱动、任务栈要落在主栈还是进程栈，这些问题在 RTOS（实时操作系统）站的开篇里接着谈。

## 本章自检

本章到此就收尾了，您可以用这几个问题核对一下自己：

1. 程序卡死的时候 IWDG 和 WWDG 谁在数？数到头之后发生的事，咱们去哪个寄存器查上一次是谁复的位？
2. 醒来以后变量都还在的是哪一种模式，醒来等于复位的是哪一种？判据是看哪个电压域有没有断了电？
3. 从停止模式醒来的时候系统时钟是谁？往下跑之前咱们必须做什么？
4. 同一块 Blue Pill 蓝板的话，睡眠、停止、待机的典型电流各差了多少倍？待机模式下普通 EXTI 线叫不醒它的原因在哪里？

<ReferenceCard>
  <ReferenceItem
    id="1"
    author="Arm Limited"
    title="Armv7-M Architecture Reference Manual"
    publisher="Arm"
    year="DDI 0403E.e"
    chapter="B1.5.17, B3.2.7, A7.7.261"
    quotes="WFI 和 WFE 是提示指令，功耗与唤醒延迟由实现定义 || WFE: if EventRegistered() then ClearEventRegister() else WaitForEvent() || SLEEPDEEP bit[2]：0 浅睡，1 深睡"
  />
  <ReferenceItem
    id="2"
    author="STMicroelectronics"
    title="RM0008: STM32F101xx/102xx/103xx/105xx/107xx reference manual"
    publisher="ST"
    year="Rev 21"
    chapter="5.4.1"
    quotes="Bit 1 PDDS: 0 Enter Stop mode when the CPU enters Deepsleep, 1 Enter Standby mode."
  />
  <ReferenceItem
    id="3"
    author="STMicroelectronics"
    title="RM0008: STM32F101xx/102xx/103xx/105xx/107xx reference manual"
    publisher="ST"
    year="Rev 21"
    chapter="5.3.3, 表 11, 表 13"
    quotes="This mode offers the lowest wakeup time || SLEEPONEXIT=1 时退出最低优先级中断服务就进场"
  />
  <ReferenceItem
    id="4"
    author="STMicroelectronics"
    title="RM0008: STM32F101xx/102xx/103xx/105xx/107xx reference manual"
    publisher="ST"
    year="Rev 21"
    chapter="5.3.4, 表 14, 31.16.1"
    quotes="All 1.8V domain clocks OFF || all EXTI Line pending bits must be reset. Otherwise, the Stop mode entry procedure is ignored"
  />
  <ReferenceItem
    id="5"
    author="STMicroelectronics"
    title="RM0008: STM32F101xx/102xx/103xx/105xx/107xx reference manual"
    publisher="ST"
    year="Rev 21"
    chapter="5.3.5, 表 15"
    quotes="The 1.8V domain is powered off. SRAM and register contents are lost except for registers in the Backup domain || In Standby mode, all I/O pins are high impedance except: Reset pad, TAMPER pin, WKUP pin"
  />
  <ReferenceItem
    id="6"
    author="STMicroelectronics"
    title="RM0008: STM32F101xx/102xx/103xx/105xx/107xx reference manual"
    publisher="ST"
    year="Rev 21"
    chapter="5.4.2"
    quotes="Bit 1 SBF: cleared only by a POR/PDR or by setting the CSBF bit || Bit 0 WUF: cleared by hardware, by a system reset or by setting the CWUF bit"
  />
  <ReferenceItem
    id="7"
    author="STMicroelectronics"
    title="STM32F103x8/xB datasheet (DS5319)"
    publisher="ST"
    year="Rev 20"
    chapter="5.3.7, 表 26"
    quotes="tWUSLEEP: 1.8 µs || tWUSTOP: 3.6 µs（正常档）或 5.4 µs（低功耗档） || tWUSTDBY: 50 µs"
  />
  <ReferenceItem
    id="8"
    author="STMicroelectronics"
    title="STM32F103x8/xB datasheet (DS5319)"
    publisher="ST"
    year="Rev 20"
    chapter="5.3.5 表 16、表 18，5.3.7 表 26"
    quotes="Sleep mode, code running from Flash, 64 MHz: 12.3 mA typ (all peripherals enabled), 4.4 mA typ (all peripherals disabled) || Stop mode, Regulator in Run mode: 24 µA typ at 3.3 V || Standby, LSI and IWDG OFF: 2 µA typ"
  />
</ReferenceCard>
