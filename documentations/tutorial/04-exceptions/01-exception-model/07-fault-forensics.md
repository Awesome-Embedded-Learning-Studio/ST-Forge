---
title: 故障取证：CFSR、HFSR、BFAR 与 MMFAR
description: 程序跑飞之后，处理器留在 CFSR、HFSR、MMFAR、BFAR 里的现场怎么读，有效位为 1 时地址寄存器才可信，压栈的返回地址怎样把咱们领回出错的那条指令，本章在电脑上验证了什么。
chapter: 4
order: 7
tags:
  - blue-pill
  - cortex-m3
  - interrupt
difficulty: intermediate
---

# 故障取证：CFSR、HFSR、BFAR 与 MMFAR

前几页把异常的路都铺完了：[名单](./01-exception-list)里咱们认过 HardFault 的来历，[压栈](./03-hardware-stacking)数过硬件存的八个字，[返回](./04-return-and-tail-chaining)讲过 EXC_RETURN 怎么还现场。这一页轮到咱们亲手办事：程序跑飞以后，怎样从处理器留下的几个寄存器里查出是哪条指令出的错、错在哪一种。[内存地图那一章的 4GB 地图页](../../03-memory/01-memory-map/01-4gb-map)里咱们读过 0x10000000，模拟器当场报了数据访问故障，[异常名单](./01-exception-list)那页答了它落到 HardFault 的前一半，这一页咱们把后一半补齐：现场留在哪儿，咱们怎么读。

## 故障是逐级升到 HardFault 的

咱们得看清跳的方向，咱们才好追现场。手册给每一类故障都配了处理函数：MemManage、BusFault、UsageFault 三个的级别可以配，HardFault 的级别固定在 -1，能压过它的只剩复位和 NMI（PM0056 在 2.4.2 的末尾写了这句），可配的三个都开着开关，故障来了就进各自的函数，直路咱们一看就懂。难走的是岔路，架构手册 B1.5.14 节把处理方式列成了三种：进对应的处理函数，升到了 HardFault，或者是在级别 -1 以上的地方出了错，才进 lockup（处理器停摆等救的状态）<RefLink id="1" preview="ARM DDI 0403E.e, B1.5.14 Fault behavior：precise fault 的三种处理方式" />。升级的路有两条，PM0056 的 2.4.2 节一共列了四条情形，咱们挑跟排查路线相干的两条来数：故障来了而它的处理函数没开，处理器把它升级成了硬故障。处理函数自己在服务时又出了同类的错，或者出了级别不比自己高的错，新来的救不了场，因为它抢不了一个正在干活的同级异常，也只能跟着升级了<RefLink id="2" preview="PM0056 Rev 7, 2.4.2 Fault escalation and hard faults：升级的四种情形" />（剩下两条咱们不展开数，其中有一条是普通异常处理函数里犯了级别不够的错，咱们在手册里能查到它同样升级）。前面[把谁压得住谁排清楚的那页](./05-priority)见过同一个道理的另一面：抢占的前提是级别更高，同级谁也动不了谁，后来的只能升级了。

```mermaid
flowchart LR
    A[出错的事件] --> B{处理函数开着吗}
    B -- 开着 --> C[MemManage / BusFault / UsageFault 各自的函数]
    B -- 关着 --> D[升级 HardFault，HFSR.FORCED 置 1]
    C -- 函数里又出错 --> D
    D -- HardFault 里再出错 --> E[lockup]
```

升级这件事给咱们留了一条重要的裁决：升级归升级，CFSR 的全名是 Configurable Fault Status Register，咱们叫它可配置故障状态寄存器，它记的还是最初那次错的性质。架构手册写升级的段落末尾补了一句，升级到 HardFault 的故障保留原故障的返回地址行为<RefLink id="3" preview="ARM DDI 0403E.e, B1.5.4 Priority escalation：升级保留原故障的 ReturnAddress()" />。所以哪怕最后进的是 HardFault，真正肇事的那次错，证据还完整躺在可配置故障的状态位里，HFSR 做的只是在门口挂一块牌子，告诉咱们这里发生过升级。牌子上的位咱们下一节就认。

## 状态寄存器：CFSR 与 HFSR

CFSR 是一个 32 位的寄存器，地址 0xE000ED28，它把三份状态寄存器拼在一起：低 8 位是 MemManage 的 MMFSR，中间 8 位是 BusFault 的 BFSR，高 16 位是 UsageFault 的 UFSR<RefLink id="4" preview="PM0056 Rev 7, 4.4.10 SCB_CFSR：word 访问 0xE000ED28" />。位是累加的，陆续出了几个错，寄存器里就立起了几个 1，咱们清零时得写 1 进去。三段里跟日常排查最贴身的几位，咱们抄成了下面的表格：

| 段 | 位 | 置 1 说明什么 |
| --- | --- | --- |
| MMFSR[7:0] | IACCVIOL（位 0） | 取指违反了 MPU 的规定，或者取到了标着永不可执行的区 |
| MMFSR[7:0] | DACCVIOL（位 1） | 一次读写违反了规定，MMFAR 里存着那个地址 |
| MMFSR[7:0] | MMARVALID（位 7） | MMFAR 的内容可信 |
| BFSR[15:8] | PRECISERR（位 9） | 精确的数据访问总线错，出错地址写进了 BFAR |
| BFSR[15:8] | IMPRECISERR（位 10） | 不精确的总线错，BFAR 不更新 |
| BFSR[15:8] | BFARVALID（位 15） | BFAR 的内容可信 |
| UFSR[31:16] | UNDEFINSTR（位 16） | 执行了处理器不认识的指令 |
| UFSR[31:16] | INVSTATE（位 17） | 状态位 EPSR.T 或 EPSR 的 IT 字段不对就开跑，跳到了 Thumb 之外 |
| UFSR[31:16] | INVPC（位 18） | 异常返回时 EXC_RETURN 的完整性检查没过 |

表格的出处是架构手册 B3.2.15 节的逐位定义<RefLink id="5" preview="ARM DDI 0403E.e, B3.2.15 CFSR：MMFSR、BFSR、UFSR 的逐位定义" />。INVSTATE 和 INVPC 两位咱们打过照面，[返回那页](./04-return-and-tail-chaining)提过把 EXC_RETURN 当地址跳会触发 INVPC，取证时咱们就在这 16 位里见到它。UNDEFINSTR 是这一页头一回见的，它记的是执行了处理器不认识的指令。

HFSR（HardFault 状态寄存器）管门口的牌子，地址咱们记作 0xE000ED2C，有用的就两位。FORCED 占的是位 30，它等于 1 的时候，就说明这次 HardFault 是升级来的，真正的肇事者还在 CFSR 里。VECTTBL 占的是位 1，取向量的读出错时它置 1。DEBUGEVT 是调试那一侧的事，咱们裸机排查碰不上它<RefLink id="6" preview="ARM DDI 0403E.e, B3.2.16 HFSR：FORCED 位 30、VECTTBL 位 1" />。排查的读法因此有了固定的次序：HFSR 里 FORCED 立起来了，咱们就转去读 CFSR 找真凶。FORCED 没立起来的话，咱们才往向量表读错或者调试事件的方向想。

## 地址寄存器：有效位守着的门

MMFAR（MemManage 故障地址寄存器，0xE000ED34）和 BFAR（BusFault 故障地址寄存器，0xE000ED38）各存一个 32 位的地址，但它们只在各自的有效位置 1 时才可信，否则读回来的值手册写作 UNKNOWN，等于没给咱们任何承诺<RefLink id="7" preview="ARM DDI 0403E.e, B3.2.17 与 B3.2.18：MMFAR、BFAR 只在 VALID 置 1 时有效" />。咱们守这样的纪律，是因为它们的更新条件很挑剔：MMFAR 只在数据访问违规（DACCVIOL）时更新，取指违规、压栈出错的那些情形它根本不碰，而 BFAR 只在精确数据总线错（PRECISERR）时更新。有效位要是没立起来的话，寄存器里躺着的可能是上一次故障的旧地址，也可能是谁都不认识的数。咱们拿它当证据之前，得看一眼 MMFSR 的位 7 或 BFSR 的位 15，这一步咱们省不得。

架构手册还给写处理函数的人提了个醒：升级可能让地址寄存器被后到的派生故障改写，所以手册强烈建议处理函数返回之前把对应的有效位清零，免得下一个故障拿旧地址当新证据<RefLink id="8" preview="ARM DDI 0403E.e, B1.5.14：升级可改写地址寄存器，返回前清 VALID 位" />。另外在 Cortex-M3 上有个特别的地方，技术参考手册写明了：BFAR 和 MFAR（MMFAR 的别名）是同一个物理寄存器，BFARVALID 与 MMARVALID 是互斥的两位，一位立起来的时候，另一位就落了下去<RefLink id="9" preview="ARM DDI 0337E, 5.12.3：BFAR 与 MFAR 是同一物理寄存器，两个 VALID 位互斥" />。所以在这块芯片上，咱们读到两个地址寄存器装着同一个数，这属于正常的现象，裁决权在有效位的手里。

## 从压栈的返回地址回到出错的那条指令

[压栈那页](./03-hardware-stacking)咱们数过，硬件压栈时把返回地址存进偏移 0x18 的格子，LR 的旧值压在 0x14 上。故障发生的时候，这个返回地址的落点在哪，架构手册的伪代码 ReturnAddress() 给了逐类别的答案：MemManage 和 UsageFault 一律指向出错的指令本身，BusFault 在同步报出的场合同样指向它，只有异步的错才指向下一条<RefLink id="10" preview="ARM DDI 0403E.e, B1.5.12 例外进入行为，ReturnAddress() 伪代码：MemManage、UsageFault 取 ThisInstrAddr()" />。升级到 HardFault 的时候，这个值是不变的，伪代码的注释里写着升级保留原故障的返回地址。所以排查的第 0 步，咱们把栈帧偏移 0x18 的那个字读出来，咱们把它交给反汇编一看，出错的指令就摆在眼前了。从寄存器回到指令的路，等下咱们拿真编译的固件走一遍。

## 电脑上真跑：把取证寄存器读进全局变量

说法到这儿都齐了，咱们编一个能当场出事的固件，看看寄存器地址在指令里长什么样。咱们给黄金模板换个 main，再写一个覆盖默认实现的 HardFault_Handler，把四个寄存器依次读进了全局变量。工程照黄金模板的编译参数编，咱们只编不烧录：

```c
#include "stm32f1xx_hal.h"

/* HardFault_Handler 覆盖 startup_stm32f103xb.s 里的 weak 默认实现 */
volatile uint32_t fault_cfsr  = 0xDEADBEEF;
volatile uint32_t fault_hfsr  = 0xDEADBEEF;
volatile uint32_t fault_mmfar = 0xDEADBEEF;
volatile uint32_t fault_bfar  = 0xDEADBEEF;

void HardFault_Handler(void);
void HardFault_Handler(void) {
    fault_cfsr  = SCB->CFSR;   /* 0xE000ED28 */
    fault_hfsr  = SCB->HFSR;   /* 0xE000ED2C */
    fault_mmfar = SCB->MMFAR;  /* 0xE000ED34 */
    fault_bfar  = SCB->BFAR;   /* 0xE000ED38 */
    for (;;) {
        __NOP();
    }
}

int main(void) {
    /* 读 Code 区里一段没登记的地址，就是内存系统那一章 ghost.s 读过的 0x10000000 */
    volatile uint32_t *const reserved = (volatile uint32_t *)0x10000000;
    (void)*reserved;
    for (;;) {
        __NOP();
    }
}
```

处理函数里咱们能直接写 `SCB->CFSR`，靠的是 CMSIS 头文件把结构体成员的偏移都对好了。咱们拿 grep 核一遍（咱们把工作目录挪到 third_party/STM32CubeF1 才跑的），成员的注释里就写着各自离 SCB 基址多远：

```bash
grep -n "uint32_t SHCSR\|uint32_t CFSR\|uint32_t HFSR\|uint32_t MMFAR\|uint32_t BFAR\|define SCS_BASE\|define SCB_BASE" Drivers/CMSIS/Include/core_cm3.h
```

```output
383:  __IOM uint32_t SHCSR;                  /*!< Offset: 0x024 (R/W)  System Handler Control and State Register */
384:  __IOM uint32_t CFSR;                   /*!< Offset: 0x028 (R/W)  Configurable Fault Status Register */
385:  __IOM uint32_t HFSR;                   /*!< Offset: 0x02C (R/W)  HardFault Status Register */
387:  __IOM uint32_t MMFAR;                  /*!< Offset: 0x034 (R/W)  MemManage Fault Address Register */
388:  __IOM uint32_t BFAR;                   /*!< Offset: 0x038 (R/W)  BusFault Address Register */
1383:#define SCS_BASE            (0xE000E000UL)                            /*!< System Control Space Base Address */
1390:#define SCB_BASE            (SCS_BASE +  0x0D00UL)                    /*!< System Control Block Base Address */
```

咱们核一遍这些偏移：SCB 的基址 0xE000ED00 是 SCS 的 0xE000E000 加 0xD00 算出来的，CFSR 的地址又是在基址上加 0x28 得来的。编译命令和产物的大小，咱们照实贴：

```bash
cmake -S . -B build -DCMAKE_BUILD_TYPE=RelWithDebInfo && cmake --build build -j4
```

```output
   text	   data	    bss	    dec	    hex	filename
    516	     17	      4	    537	    219	STM32F1.elf
```

咱们反汇编出处理函数，寄存器的地址在指令里现了形：

```bash
arm-none-eabi-objdump -d --disassemble=HardFault_Handler STM32F1.elf
```

```output
0800010c <HardFault_Handler>:
 800010c:	4b07      	ldr	r3, [pc, #28]	@ (800012c <HardFault_Handler+0x20>)
 800010e:	4908      	ldr	r1, [pc, #32]	@ (8000130 <HardFault_Handler+0x24>)
 8000110:	6a98      	ldr	r0, [r3, #40]	@ 0x28
 8000112:	4a08      	ldr	r2, [pc, #32]	@ (8000134 <HardFault_Handler+0x28>)
 8000114:	6008      	str	r0, [r1, #0]
 8000116:	6ad8      	ldr	r0, [r3, #44]	@ 0x2c
 8000118:	4907      	ldr	r1, [pc, #28]	@ (8000138 <HardFault_Handler+0x2c>)
 800011a:	6010      	str	r0, [r2, #0]
 800011c:	6b58      	ldr	r0, [r3, #52]	@ 0x34
 800011e:	4a07      	ldr	r2, [pc, #28]	@ (800013c <HardFault_Handler+0x30>)
 8000120:	6008      	str	r0, [r1, #0]
 8000122:	6b9b      	ldr	r3, [r3, #56]	@ 0x38
 8000124:	6013      	str	r3, [r2, #0]
 8000126:	bf00      	nop
 8000128:	e7fd      	b.n	8000126 <HardFault_Handler+0x1a>
 800012a:	bf00      	nop
 800012c:	e000ed00 	.word	0xe000ed00
 8000130:	2000000c 	.word	0x2000000c
 8000134:	20000008 	.word	0x20000008
 8000138:	20000004 	.word	0x20000004
 800013c:	20000000 	.word	0x20000000
```

咱们把指令和偏移对一遍数。字面量池里躺着的是 0xE000ED00，四条取数指令都在它上面加了偏移，咱们挨个认了过去：`#0x28` 取的是 CFSR，`#0x2c` 取的是 HFSR，`#0x34` 取的是 MMFAR，`#0x38` 取的是 BFAR，跟 CMSIS 头文件注释里的偏移一一对上了。取回来的值再存进四个全局变量，咱们拿 `nm` 一看，它们住在 SRAM 的头上：

```bash
arm-none-eabi-nm STM32F1.elf | grep fault_
```

```output
20000000 D fault_bfar
2000000c D fault_cfsr
20000008 D fault_hfsr
20000004 D fault_mmfar
```

main 那头咱们也看一下，出错的指令落在哪个地址上：

```bash
arm-none-eabi-objdump -d --disassemble=main STM32F1.elf
```

```output
08000140 <main>:
 8000140:	f04f 5380 	mov.w	r3, #268435456	@ 0x10000000
 8000144:	681b      	ldr	r3, [r3, #0]
 8000146:	bf00      	nop
 8000148:	e7fd      	b.n	8000146 <main+0x6>
```

出错的是地址 0x08000144 上的 `ldr r3, [r3, #0]`，r3 在前一条指令里装好了 0x10000000。这一页是咱们真跑出来的：固件编出来了，取证寄存器的地址也确实在指令里现了形。可故障真发生时寄存器里装的是什么，模拟器和电脑都替不了咱们，这一步留成了下面的实验槽位。

## 读保留地址那次故障，取证寄存器会给出什么

真板现场该是什么样，手册已经把预言写好了，咱们照着读一遍。BusFault 的使能位复位后是闭着的（BusFault 的使能位住在 SHCSR 里，SHCSR 的全名是系统处理函数控制及状态寄存器，[异常名单](./01-exception-list)那页查过它的复位值），所以 0x10000000 那次读升级成了 HardFault，HFSR 的 FORCED 该立起来。错误的性质按 B1.5.14 的定义，精确的数据访问总线错会把出错地址写进 BFAR，所以 BFSR 的 PRECISERR 该置 1，BFARVALID 也跟着置了 1，BFAR 里该躺着的正是 0x10000000。咱们把预言拼成数念出来：CFSR 该读到 0x00008200，HFSR 该读到的是 0x40000000，BFAR 该读到的是 0x10000000。栈帧偏移 0x18 的返回地址，照前面 ReturnAddress() 伪代码的答案该落在 0x08000144，也就是反汇编里 `ldr` 的那一行。MMFAR 的读数咱们不作预言，因为它在这颗芯片上跟 BFAR 共用了同一个物理寄存器，而 MMARVALID 没立，读到的数不作数。

::: details 实验记录（待补）
验证层：真板（咱们手里的开发板），咱们接上调试器之后，用调试器读寄存器的读数就行。
要观察什么：咱们往板上烧这个固件，让它故意读一个空指针或者没登记的地址，然后咱们在 HardFault_Handler 的循环处暂停，把 CFSR、HFSR、MMFAR 和 BFAR 的读数读出来，连同栈帧偏移 0x18 处的返回地址一起读。
预期现象：按手册的预言，咱们应当看到 CFSR 是 0x00008200，HFSR 该读到的是 0x40000000，BFAR 该读到的是 0x10000000，返回地址指向 `ldr` 的那一行。MMARVALID 没立起来的话，咱们不拿 MMFAR 的读数当证据。
手册依据：咱们查的 ARM DDI 0403E.e 里，B1.5.14 写了精确数据错写 BFAR、升级保留返回地址，B3.2.15 到 B3.2.18 是四个寄存器的位定义与有效位，加上 PM0056 Rev 7 的 2.4.3（状态寄存器与地址寄存器的分工）。
记录：待填的模板，咱们还没在开发板上验证过。
:::

## 处理函数自己出错：lockup

还有一条路咱们得交代清楚，因为它收不了尾。HardFault 自己的级别是 -1，它运行的时候，要是处理函数又出了错，升级的路已经到头了，架构手册 B1.5.15 节给这样的情形定了专门的名字叫 lockup：处理器停下正常的指令执行，反复从同一个固定地址取指令，同时把手里的故障状态位照实立上，调试用的暂停控制与状态寄存器（DHCSR）也记了一笔，它的第 19 位 S_LOCKUP 置 1<RefLink id="11" preview="ARM DDI 0403E.e, B1.5.15 Unrecoverable exception cases：lockup 的定义与表现" />。能把它救出来的路，咱们用得上的有三条：复位、NMI，或者调试器的暂停命令。手册还写了第四条，要是 lockup 本身是内存错误引起的，错误自己解除了也能出来，咱们排查时碰不上它就不展开。PM0056 的 2.4.4 节用 F103 的口吻把条件又写了一遍：在 NMI 或者硬故障处理函数里发生硬故障，处理器就进了 lockup，它一直待到复位或者 NMI 的到来<RefLink id="12" preview="PM0056 Rev 7, 2.4.4 Lockup" />。咱们在板上见到 LED 不闪、调试器一暂停 PC 停在怪地方，咱们就该往 lockup 上想，此时还能说明错的性质的，只剩 CFSR 和 HFSR 里立着的位。

排查看现场的次序，咱们已经走完了。状态位告诉咱们错的性质，有效位替咱们把住地址寄存器的门，栈帧里的返回地址把咱们领回出错的指令。异常这一章咱们到这儿合上了，下一章咱们去 SysTick 定时器，把它的四个寄存器和校准值的底细翻出来。

## 合上文档，自检一下

这一页收的是整个异常模型站的尾。咱们合上文档、不查资料，把下面的问题各自答一遍：

- 复位、NMI、HardFault 的级别各是多少，可配的三个故障关着开关时，故障为什么落到 HardFault？
- 升级之后 CFSR 里记的是谁的证据，HFSR 里哪一位告诉咱们这次是升级来的？
- MMFAR 和 BFAR 分别在什么条件下才更新，咱们读它们之前为什么必须看有效位？Cortex-M3 上这两个地址寄存器有什么特别的地方？
- 栈帧偏移 0x18 存的返回地址，在精确数据故障时指向哪条指令？
- lockup 在什么情形下发生，哪几条路能把处理器带出来？
- 读 0x10000000 那次故障，咱们预言的 CFSR、HFSR、BFAR 三个值各是多少，哪一层还留着槽位？

答不上来的问题，咱们翻回对应的页面再读：头两问回[异常名单](./01-exception-list)和这一页的前两节，中间两问回[硬件压栈](./03-hardware-stacking)和地址寄存器一节，lockup 的那一问在这一页，预言在前面的“读保留地址那次故障，取证寄存器会给出什么”一节写好了，验证的范围咱们在下面收拢。

::: tip 三层验证
电脑：取证固件照黄金模板的参数真编了，反汇编里 0xE000ED00 加四个偏移的取数指令、全局变量的 SRAM 地址、main 里 `ldr` 的地址，咱们全拿 objdump 和 nm 真跑贴的输出，CMSIS 成员的偏移也用 grep 核过。

模拟器：[内存地图那一章的 4GB 地图页](../../03-memory/01-memory-map/01-4gb-map)里它报过 DataAccessFault，压栈和取向量都做全了，不过取证寄存器它没建模，读不出 CFSR 和 BFAR 的读数，咱们没拿它冒充证据。

真板：故障发生后四个寄存器的读数、返回地址指向出错指令，咱们留了槽位在正文里，接上调试器由您来填。
:::

<ReferenceCard>
  <ReferenceItem
    id="1"
    author="Arm Limited"
    title="Armv7-M Architecture Reference Manual (ARM DDI 0403E.e)"
    publisher="Arm"
    year="2021"
    chapter="B1.5.14 Fault behavior"
    quotes="handles a precise fault in one of the following ways ... Take a HardFault exception"
  />
  <ReferenceItem
    id="2"
    author="STMicroelectronics"
    title="PM0056: STM32F10x Cortex-M3 programming manual"
    publisher="ST"
    year="2018"
    chapter="2.4.2 Fault escalation and hard faults"
    quotes="A fault occurs and the handler for that fault is not enabled"
  />
  <ReferenceItem
    id="3"
    author="Arm Limited"
    title="Armv7-M Architecture Reference Manual (ARM DDI 0403E.e)"
    publisher="Arm"
    year="2021"
    chapter="B1.5.4 Priority escalation"
    quotes="A fault that is escalated to a HardFault retains the ReturnAddress() behavior of the original fault"
  />
  <ReferenceItem
    id="4"
    author="STMicroelectronics"
    title="PM0056: STM32F10x Cortex-M3 programming manual"
    publisher="ST"
    year="2018"
    chapter="4.4.10 Configurable fault status register (SCB_CFSR)"
    quotes="Access the complete CFSR with a word access to 0xE000ED28"
  />
  <ReferenceItem
    id="5"
    author="Arm Limited"
    title="Armv7-M Architecture Reference Manual (ARM DDI 0403E.e)"
    publisher="Arm"
    year="2021"
    chapter="B3.2.15 Configurable Fault Status Register, CFSR"
    quotes="A precise data access error has occurred, and the processor has written the faulting address to the BFAR"
  />
  <ReferenceItem
    id="6"
    author="Arm Limited"
    title="Armv7-M Architecture Reference Manual (ARM DDI 0403E.e)"
    publisher="Arm"
    year="2021"
    chapter="B3.2.16 HardFault Status Register, HFSR"
    quotes="1 Processor has escalated a configurable-priority exception to HardFault"
  />
  <ReferenceItem
    id="7"
    author="Arm Limited"
    title="Armv7-M Architecture Reference Manual (ARM DDI 0403E.e)"
    publisher="Arm"
    year="2021"
    chapter="B3.2.17 MMFAR 与 B3.2.18 BFAR"
    quotes="Valid only when BFSR.BFARVALID is set, otherwise reads as UNKNOWN"
  />
  <ReferenceItem
    id="8"
    author="Arm Limited"
    title="Armv7-M Architecture Reference Manual (ARM DDI 0403E.e)"
    publisher="Arm"
    year="2021"
    chapter="B1.5.14 Fault behavior"
    quotes="clear to zero the VALID bit corresponding to the fault address"
  />
  <ReferenceItem
    id="9"
    author="Arm Limited"
    title="Cortex-M3 r1p1 Technical Reference Manual, ARM DDI 0337E"
    publisher="Arm"
    year="2006"
    chapter="5.12.3 Fault status registers and fault address registers"
    quotes="BFAR and MFAR are the same physical register. Because of this, the BFARVALID and MFARVALID bits are mutually exclusive"
  />
  <ReferenceItem
    id="10"
    author="Arm Limited"
    title="Armv7-M Architecture Reference Manual (ARM DDI 0403E.e)"
    publisher="Arm"
    year="2021"
    chapter="B1.5.12 Exception entry behavior, ReturnAddress()"
    quotes="elsif ExceptionType == MemManage then result = ThisInstrAddr()"
  />
  <ReferenceItem
    id="11"
    author="Arm Limited"
    title="Armv7-M Architecture Reference Manual (ARM DDI 0403E.e)"
    publisher="Arm"
    year="2021"
    chapter="B1.5.15 Unrecoverable exception cases"
    quotes="the processor suspends normal instruction execution and enters Lockup state"
  />
  <ReferenceItem
    id="12"
    author="STMicroelectronics"
    title="PM0056: STM32F10x Cortex-M3 programming manual"
    publisher="ST"
    year="2018"
    chapter="2.4.4 Lockup"
    quotes="enters a lockup state if a hard fault occurs when executing the NMI or hard fault handlers"
  />
</ReferenceCard>
