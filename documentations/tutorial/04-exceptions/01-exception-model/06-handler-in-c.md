---
title: 用 C 写处理函数：调用约定、volatile 与短小
description: 一个普通的 C 函数凭什么能坐上向量表里的位置。寄存器的保存由硬件和编译器两边分工，volatile 替咱们把编译器看不见的写手报给编译器，处理函数要写得短的道理藏在抢占的规则里。
chapter: 4
order: 6
tags:
  - blue-pill
  - cortex-m3
  - interrupt
difficulty: intermediate
---

# 用 C 写处理函数：调用约定、volatile 与短小

上一页咱们在[抢占级别、子级别与中断控制器寄存器](./05-priority)里把谁压得住谁排清楚了，级别的问题到那儿算是收了尾。这一页咱们接着办一件悬了三章的事。C 语言的硬件侧面那一章讲函数指针的时候咱们留过话，[函数指针那一页](../../00-foundations/04-c-hardware-side/05-function-pointers)说向量表的表项装的就是函数指针，中断一来它就按表把地址装进了 PC。可咱们从来没有在任何一行 C 代码里调用过 SysTick_Handler 这个函数，这就是怪事一桩了。它就是一个平平常常的 C 函数，参数表是空的，返回类型是 void 而已，编译器为它生成的指令跟别的函数没有两样。凭什么一个为普通调用准备的函数，能直接坐上向量表里的位置让硬件跳进去？坐进去之后它要读写变量，那么您的哪些变量得加 volatile？还有一条人人都在说的经验，您的处理函数要写得短，短的道理又长在哪里？咱们这一页把三件事都办掉，每一件都拿手册和真跑的输出当证据。

## 凭什么普通 C 函数能当处理函数

答案分成了两半，咱们把两半都摊开来，再看它们怎么对上的。黄金模板里的 SysTick 处理函数，笔者在模板工程里的 firmware/system.c 第 25 行翻到了它，把它原样搬出来给您看：

```c
void SysTick_Handler(void) { HAL_IncTick(); }
```

一行就写完了。它能这么省事，靠的是一套叫调用约定的东西。调用约定这个词的英文是 calling convention，说的是函数跟函数之间怎么传参数、哪些寄存器归谁保存的成文规定。Arm 上有一份正式的文本，它的名字叫 AAPCS，它的全称是 Procedure Call Standard for the Arm Architecture，咱们手册柜里就存着它。它把 16 个核心寄存器的用法列成了表，咱们挑承重的两行念给您听。r0 到 r3 是传参数和返回结果用的，也能拿来当草稿纸用的，谁拿去写了都不用还回去。r4 到 r11 是装函数局部变量用的，函数要动它们的话，就得把旧值保存好了，走的时候原样还回去。手册的原话是这一句，一个子程序必须保存好 r4-r8、r10、r11 和 SP 的内容<RefLink id="1" preview="AAPCS, Machine Registers 一节：A subroutine must preserve the contents of the registers r4-r8, r10, r11 and SP" />。

硬件那一半咱们在[进入异常时硬件压了哪八个字](./03-hardware-stacking)数过，ST 的 Cortex-M3 编程手册 PM0056 的 2.3.7 节列出的栈帧正好是八个字，里面装着 R0 到 R3、R12、返回地址、PSR 和 LR<RefLink id="2" preview="PM0056 Rev 7, 2.3.7 Exception entry and return" />。您把两份名单并排放在一起，事情就自己出来了。硬件压下的 r0 到 r3 和 r12，恰好就是调用约定里写了不用归还的那几个。剩下的 r4 到 r11，恰好落在要用就得保存、走时要归还的那一拨里。硬件把不用还的都保好了，需要归还的交给编译器，而编译器照着 AAPCS 生成代码，把函数里动过的 r4 到 r11 在函数开头压进栈、在结尾把它们退出来。咱们两边一对照，被打断的程序手里的每个寄存器都有人管，一个也没有漏掉的。

```mermaid
flowchart LR
    subgraph hw["硬件在进入异常时压栈（八个字）"]
        A[r0 r1 r2 r3] --- B[r12] --- C[返回地址 PC] --- D[PSR] --- E[LR]
    end
    subgraph cc["编译器照 AAPCS 在函数里自己保存"]
        F[r4 r5 r6 r7] --- G[r8 r10 r11] --- H[函数要调用别人时连 LR 一起压]
    end
    hw ~~~ cc
```

咱们口说无凭，拿黄金模板固件反汇编看一眼真的代码。HAL_Delay 是一个要调用别人的函数，它开头怎么保存寄存器的，咱们把命令和输出原样贴给您：

```bash
.dsh/rewrite/tools/firmware_probe.sh objdump -d --disassemble=HAL_Delay
```

```output
080002bc <HAL_Delay>:
 80002bc:	b538      	push	{r3, r4, r5, lr}
 80002be:	4604      	mov	r4, r0
 80002c0:	f7ff fff6 	bl	80002b0 <HAL_GetTick>
 80002c4:	1c63      	adds	r3, r4, #1
 80002c6:	4605      	mov	r5, r0
 80002c8:	d002      	beq.n	80002d0 <HAL_Delay+0x14>
 80002ca:	4b04      	ldr	r3, [pc, #16]	@ (80002dc <HAL_Delay+0x20>)
 80002cc:	781b      	ldrb	r3, [r3, #0]
 80002ce:	441c      	add	r4, r3
 80002d0:	f7ff ffee 	bl	80002b0 <HAL_GetTick>
 80002d4:	1b40      	subs	r0, r0, r5
 80002d6:	42a0      	cmp	r0, r4
 80002d8:	d3fa      	bcc.n	80002d0 <HAL_Delay+0x14>
 80002da:	bd38      	pop	{r3, r4, r5, pc}
 80002dc:	20000004 	.word	0x20000004
```

头一条指令就把咱们要的证据递过来了。它把 r4 和 r5 压了栈，因为函数体要用它们装 Delay 的数值和起点的 tick 值，r4 和 r5 两个寄存器属于要用就得保存的那一拨，结尾的 pop 指令把它们原样退了回去。LR 也一起进了栈，因为这个函数要调用 HAL_GetTick 的缘故，调用会把旧的 LR 覆盖掉，旧的返回地址得存好了再走。结尾还有一处值得您多看一眼，pop 的列表里装的是 pc，HAL_Delay 是被普通代码调用的，它退回的当然是普通的返回地址。处理函数的返回走的也是同一条路，只是 LR 里装的是暗号 EXC_RETURN，前面[异常返回、咬尾与迟到那一页](./04-return-and-tail-chaining)给咱们讲过，硬件认出了这个值就把返回拦下来自己接手，C 函数自己连一个字的特殊写法都不用添。谁在什么时候保存什么，您到这儿就看全了。

## volatile：把编译器看不见的写手报给编译器

处理函数凭什么能当，到上一节咱们说完了。坐上去之后它就要开始干活了，一干活就免不了读写变量。那么哪些变量得加 volatile 呢？咱们接着办。volatile 关键字替咱们跟编译器说一句话，这个变量随时可能被您看不见的手改掉，所以每一次用都要老老实实从内存重新读，每一次写都要老老实实地写回内存，也不许它被偷偷地缓存在寄存器里，更不许把循环里的读取搬到循环外面去。中断恰恰是咱们看不见的一只手，它什么时候来，在编译器的眼里没有任何规律，所以跟中断共享的变量得加它。HAL 的节拍变量就是现成的例子，头文件里的声明咱们照原文搬给您：

```c
extern __IO uint32_t uwTick;
```

咱们接着看，这里的 `__IO` 是 CMSIS 头文件里定义的宏，core_cm3.h 的第 170 行写着它的真身：

```c
#define     __IO    volatile             /*!< Defines 'read / write' permissions */
```

咱们看这行声明的意思，HAL_IncTick 在处理函数里给 uwTick 加了一，而 HAL_Delay 和 HAL_GetTick 在主程序这边读它，同一个变量就这样被两只手碰着了，加 volatile 的理由到这儿就齐了。

光看声明咱们还差点底气，volatile 到底挡住了编译器的哪一步，笔者在自己电脑上编了个小实验，两个等待循环各等一个标志位的做法，一个变量加了 volatile，另一个却省了它。代码放在了仓库的 .dsh/rewrite/scratch/06-handler-in-c/ 目录里，文件的名字叫 flag_volatile.c，怎么编译咱们马上贴给您：

```c
int flag_plain;
volatile int flag_vol;

/* 这两个函数扮演中断处理函数：中断来了才把它们跑起来，
   等待循环的编译器看不见这个调用时机 */
void set_flags(void) __attribute__((noinline));
void set_flags(void) { flag_plain = 1; flag_vol = 1; }

int wait_plain(void) { while (!flag_plain) {} return flag_plain; }
int wait_vol(void)   { while (!flag_vol) {} return flag_vol; }
```

笔者拿 -O2 优化把它编了出来，进到 scratch 目录里把反汇编对着看了一遍：

```bash
cd .dsh/rewrite/scratch/06-handler-in-c
gcc -O2 -c flag_volatile.c -o flag_volatile.o
objdump -d flag_volatile.o
```

```output
0000000000000020 <wait_plain>:
  20:	8b 05 00 00 00 00    	mov    0x0(%rip),%eax        # 26 <wait_plain+0x6>
  26:	85 c0                	test   %eax,%eax
  28:	74 06                	je     30 <wait_plain+0x10>
  2a:	c3                   	ret
  30:	eb fe                	jmp    30 <wait_plain+0x10>

0000000000000040 <wait_vol>:
  40:	8b 05 00 00 00 00    	mov    0x0(%rip),%eax        # 46 <wait_vol+0x6>
  46:	85 c0                	test   %eax,%eax
  48:	74 f6                	je     40 <wait_vol>
  4a:	8b 05 00 00 00 00    	mov    0x0(%rip),%eax        # 50 <wait_vol+0x10>
  50:	c3                   	ret
```

两条循环的差别您一眼就能数出来。wait_plain 的循环体只剩一条 jmp 指令自己跳自己，它把 flag_plain 读了一次装进 eax 寄存器，往后就守着寄存器里的旧数打转，哪怕 set_flags 真的把内存里的数改成了 1，这个循环也就永远出不去了。wait_vol 的循环从 40 号地址到 48 号地址，每一圈都把 mov 指令重新执行了一遍，把 flag_vol 从内存里重新读了一遍回来，别人改了它就看得见了。站在编译器的角度想，wait_plain 的循环里没有任何它看得见的写，把读取搬出循环之后的程序，看起来是一点都没有变的，它就真的搬了。中断恰恰是编译器永远看不见的写手，volatile 就是把这一点告诉编译器的唯一办法。

需要加 volatile 的变量，咱们数下来有两类。一类是跟中断共享的全局，处理函数写了它，而主程序在这边读它，uwTick 就是这类里的样板。另一类就是外设寄存器了，咱们在[内存系统那一章讲 volatile 根子的那一页](../../03-memory/03-memory-physics/05-volatile-root)从硬件侧面见过它们的脾气，寄存器的内容由硬件自己翻动，您读一次是一个样，再读可能就换了。CMSIS 把芯片每个外设的寄存器都排成了结构体，F103 的 ODR 和 BSRR 两个字段全带着 `__IO`，咱们顺手认一认 ODR，它存的就是引脚现在的输出，您引脚要高还是要低，读了它就知道，stm32f103xb.h 的 362 到 363 行写的正是它们：

```c
  __IO uint32_t ODR;
  __IO uint32_t BSRR;
```

咱们数下来，普通的局部变量两类都占不上，处理函数里的局部量只有它自己用，加 volatile 是白费的，不加就对了。

## 读改写的空当：把内存那一章的话接上

内存系统那一章给咱们留过两笔。讲位带的时候，咱们看到 `reg |= 1u << 13` 这行 C 落成指令是读、改、写三步，读和写之间中断要是插进来改了同一个寄存器，咱们写回去的旧值就把人家的改动盖掉了。讲 volatile 根子的[那一页](../../03-memory/03-memory-physics/05-volatile-root)接着说，堵住这个口子的路子有两条，一条用 BSRR 这类写一步就到位的寄存器，另一条路是咱们把中断暂时挡住，还说异常与中断这一章接着给咱们讲。讲到的地方就是这儿，[位带那一页](../../03-memory/01-memory-map/04-bit-band)立的题，咱们把两条路都收掉，真跑的输出就贴在下面。

丢更新的这件事，笔者写了个十来行的小程序，也放进了 scratch 目录里，文件的名字叫 lost_update.c。它把读和写中间留出了一个空当，让扮演中断的函数恰好在空当里跑：

```c
#include <stdio.h>

volatile unsigned counter = 1000;

/* 模拟中断处理函数：进来一次，计数加一 */
static void fake_handler(void) { counter = counter + 1; }

/* 版本一：读改写三步中间留了一个空当，模拟中断恰好在空当里来了 */
static unsigned rmw_with_gap(void) {
    unsigned old = counter;   /* 第一步：读 */
    fake_handler();           /* 中断在这个空当里改了 counter */
    counter = old + 1;        /* 第三步：写回的是旧值加一 */
    return counter;
}

/* 版本二：三步之间没有空当，中断插不进来 */
static unsigned rmw_without_gap(void) {
    unsigned old = counter;   /* 读 */
    counter = old + 1;        /* 改完立刻写 */
    return counter;
}

int main(void) {
    unsigned a = rmw_with_gap();
    printf("读改写中间插了中断: %u (没丢数的话应当是 1002)\n", a);
    unsigned b = rmw_without_gap();
    printf("三步之间没有空当:   %u (应当是 1003)\n", b);
    return 0;
}
```

编译跑了一遍，输出是咱们真跑出来的：

```bash
cd .dsh/rewrite/scratch/06-handler-in-c
gcc -O2 -o lost_update lost_update.c
./lost_update
```

```output
读改写中间插了中断: 1001 (没丢数的话应当是 1002)
三步之间没有空当:   1002 (应当是 1003)
```

第一行就是丢更新的现场。扮演中断的函数明明把 1000 加成了 1001，可是主流程拿着它进函数之前读回来的旧数 1000，算出 1001 又写了回去，中断那一次加法就这么没了，两次加法只落进去了一次。对照的第二行没有空当，两次加法也就一次没有丢了。这里有个分寸值得您留意，volatile 在这个实验里是帮不上忙的，counter 加了 volatile 它照样丢数，因为 volatile 保证的是每次都真的读、真的写，保证不了读和写之间没人插进来，这其实是两码事。真板上读改写的三条指令中间，中断是随时能落进来的，空当是真实存在的，咱们小程序里的函数调用只是把这个空当摆到了明处，让您看得见而已。

堵住空当的两条路，咱们把 BSRR 这一步走完。ST 的 F103 参考手册 RM0008 在 GPIO 一章的开头把这层设计意图写得明明白白，BSRR 和 BRR 的用途，就是让对 GPIO 寄存器的读改访问能够原子地完成，这样读和改之间就不会有中断发生的风险<RefLink id="3" preview="RM0008 Rev 21, 9.2 General purpose I/O（GPIO）功能描述：The purpose of the GPIOx_BSRR and GPIOx_BRR registers is to allow atomic read/modify accesses" />。写一步到位的意思是您不用读回旧值，您往低 16 位写 1，引脚就给置起来了，您往高 16 位写 1，它就给放下去了。RM0008 的 9.2.5 节把这两半逐位定义了，还交代了同一位两边都写的时候，置位的一方是占上风的。HAL 里现成的用例是 HAL_GPIO_TogglePin，咱们反汇编出来看它怎么写的：

```bash
.dsh/rewrite/tools/firmware_probe.sh objdump -d --disassemble=HAL_GPIO_TogglePin
```

```output
080005b8 <HAL_GPIO_TogglePin>:
 80005b8:	68c3      	ldr	r3, [r0, #12]
 80005ba:	ea01 0203 	and.w	r2, r1, r3
 80005be:	ea21 0103 	bic.w	r1, r1, r3
 80005c2:	ea41 4102 	orr.w	r1, r1, r2, lsl #16
 80005c6:	6101      	str	r1, [r0, #16]
 80005c8:	4770      	bx	lr
```

您拿偏移对一遍就清楚了。头一条指令读的是 r0 加 0xC 的地方，0xC 正是 ODR 在 GPIO 结构体里的偏移，它把引脚的现状取了回来。末一条指令写的是 r0 加 0x10 的地方，0x10 换成了 BSRR 的偏移，中间那几条算术指令在拼 BSRR 要的写法，该置位的引脚拼进低 16 位，该清零的拼进高 16 位。读是读了，可写回去的目标换了寄存器，落点在 BSRR 上而不在 ODR 上。所以就算中断在中间把 ODR 改了，不管改的是别的引脚还是同一个引脚，BSRR 的写只动咱们要动的几个引脚，别人的改动原样留在了 ODR 里没有动过。另一条路是把读和写包进一段中断进不来的窗口里，挡住中断的开关叫 PRIMASK（Cortex-M3 的中断屏蔽寄存器，往里写 1 就把中断关了），它在处理器站的[寄存器名单那一页](../../02-processor/01-programming-model/04-register-roster)露过面，PM0056 在异常屏蔽寄存器一节定义了它。关中断挡住的是几条指令的窗口，可读改写本身要跑很多条指令的场景，光靠关中断就不够用了，真碰到了咱们再展开。

## 短小：抢占的规则替您划的线

还剩了最后一件事，处理函数为什么人人都要您写短。短的道理写在抢占的规则里。PM0056 的 2.3.7 节开头的术语表写着，一个异常要压过正在执行的处理函数，它的级别必须更高，够不上这个条件的异常只能挂起等着<RefLink id="2" />。所以处理函数每多跑一拍，同级和更低的中断就得多排一拍的队，被打断的主程序也多停一拍。SysTick 默认还常常被排在最低的级别上，它要是被堵在一个长函数的后面，HAL 的整个时间基准就跟着慢下来了。

反面教材咱们手里就有一个现成的。您要是往处理函数里塞一个 HAL_Delay 会怎么样？开头贴过的 HAL_Delay 反汇编里，它在 bcc.n 的跳转上转圈，每一圈都调用了 HAL_GetTick 去读 uwTick，就等着 uwTick 往前走了。可 uwTick 要往前走的话，靠的是 SysTick 中断能进得来。您这个处理函数的级别只要不低于 SysTick，SysTick 就永远压不进来了，uwTick 就永远停在原地，HAL_GetTick 每一圈读回来的都是同一个数，这个循环就出不去了。挂死的处理函数还连带着把所有够不上抢占级别的中断一起拖住，整颗芯片的中断系统就停在一条死路上。这算不上什么刁钻的角落，初写中断的人最容易犯的错，恰恰就是在处理函数里顺手延了个时，所以这一段值得您当真。

短的写法其实就一条原则，处理函数只干非它不可的事，慢活就留给主循环去干了。黄金模板给了咱们一个够短的样板，HAL_IncTick 的全部家当拢共八条指令，读了 uwTick，也读了 uwTickFreq，uwTickFreq 是 HAL 里留给咱们调的节拍步长，咱们不动它的话默认就是 1，HAL_IncTick 把两个数加在了一起，写回了内存，转身就返回了。它已经短到不值得再省了。您往后写 EXTI 或者串口的处理函数时就照这个尺寸掌眼，动几个标志、收一个字节就够了，要算的、要等的、要打印的，都搬到了主循环里去。

::: details 实验记录（待补）
验证层：真板（咱们手里的开发板，接好了调试器，咱们在 SysTick_Handler 里下断点就行）。
要观察什么：咱们让断点停在 SysTick_Handler 里，然后单步地走进 HAL_IncTick，每回停下来都把 uwTick 在 SRAM 里的那个字读一遍。
预期现象：咱们每回停进断点，读出来的 uwTick 都比上一回大了 1，因为 SysTick 的中断每 1ms 来一次，而 HAL_IncTick 每进一次，就给它加上了 uwTickFreq（默认就是 1）。
手册依据：咱们查的 PM0056 Rev 7，2.3.7 节写了异常进入与返回的流程，uwTick 的声明在 HAL 的 stm32f1xx_hal.h 里，加一的逻辑咱们在 HAL_IncTick 的反汇编里把每一条都念过了。
记录：待填的模板，咱们还没在开发板上验证过。
:::

这一页咱们把 C 处理函数的三个问题都收了尾。它能当上处理函数的原因，是硬件压栈和 AAPCS 的保存分工严丝合缝地对上了。要加 volatile 的变量，是跟中断共享的全局和外设寄存器，volatile 挡住的是编译器把读取搬出循环的举动。要写得短的道理，是同级和更低的中断都在门外排着队，长了就误了大家的事。可处理函数也是会写错的，指针跳歪了、栈压坏了、读了个没主的地址，这些错落下的现场长什么样、去哪儿找物证，下一页咱们就去干这个，咱们在[故障取证](./07-fault-forensics)里见。

<ReferenceCard>
  <ReferenceItem
    id="1"
    author="Arm Limited"
    title="Procedure Call Standard for the Arm Architecture (AAPCS)"
    publisher="Arm"
    year="2021"
    chapter="Machine Registers, Core registers"
    quotes="A subroutine must preserve the contents of the registers r4-r8, r10, r11 and SP (and r9 in PCS variants that designate r9 as v6). || The first four registers r0-r3 (a1-a4) are used to pass argument values into a subroutine and to return a result value from a function."
  />
  <ReferenceItem
    id="2"
    author="STMicroelectronics"
    title="PM0056: STM32F10x Cortex-M3 programming manual"
    publisher="ST"
    year="2018"
    chapter="2.3.7 Exception entry and return"
    quotes="The stack frame contains the following information: R0-R3, R12, Return address, PSR, LR. || Preemption: When the processor is executing an exception handler, an exception can preempt the exception handler if its priority is higher than the priority of the exception being handled."
  />
  <ReferenceItem
    id="3"
    author="STMicroelectronics"
    title="RM0008: STM32F101xx, STM32F102xx, STM32F103xx, STM32F105xx, and STM32F107xx reference manual"
    publisher="ST"
    year="2021"
    chapter="9.2.5 Port bit set/reset register (GPIOx_BSRR)"
    quotes="The purpose of the GPIOx_BSRR and GPIOx_BRR registers is to allow atomic read/modify accesses to any of the GPIO registers. This way, there is no risk that an IRQ occurs between the read and the modify access. || If both BSx and BRx are set, BSx has priority."
  />
</ReferenceCard>
