---
title: 轮询与更新中断
description: 外设章定时器的第三章：咱们接着上一页一秒一次的更新事件往下走，看程序怎样知道事件到了，把查标志的轮询与开中断的两条路都走一遍，两版代码都真编译过了，再讲清中断处理函数里为什么头一句就得清 UIF。
chapter: 8
order: 3
tags:
  - blue-pill
  - timer
difficulty: intermediate
---

# 轮询与更新中断

[上一页](./02-prescale-and-reload)咱们把周期算到了一秒整（PSC 写的是 6399，ARR 写的是 9999），更新事件就每秒来一次了，收尾留下的问题是：事件来了，程序靠什么知道。这一页就把这个接住的动作讲清楚。接的法子有两条，轮询是程序在主循环里反复读定时器的状态寄存器，看到标志置起来了再动手，中断是让硬件在事件发生的瞬间把程序拽过去的。两条路咱们都写出来真编译过了，反汇编也照原样贴了出来，对照着看两种写法各多了哪几步，最后把清标志的机关单独讲明白。

## 标志、使能与事件生成的三个寄存器

事件到点了之后，定时器把它记在状态寄存器 TIMx_SR 的第 0 位 UIF 上，咱们到手册里把它的条文搬出来。RM0008 的 15.4.5 节给 UIF 这个位写的条文是：更新事件发生的时候它会被硬件置起，清零的活儿由软件来做，置起来的时候读数是 1，手册把 1 的含义写成更新中断挂起<RefLink id="1" preview="RM0008 Rev 21, 15.4.5 TIMx_SR Bit 0 UIF：set by hardware on an update event, cleared by software, 1: Update interrupt pending" />。它的地址是偏移 0x10，上一页的反汇编里写 16 的那行 str 落点就是它（objdump 打印的偏移是十进制，16 就是十六进制的 0x10）。

标志去不去叫程序的决定权，在另一个寄存器的手里。TIMx_DIER 的名字里带着 DMA 与中断两层使能，咱们这一页只看中断的半边：它的第 0 位叫 UIE，写 0 的时候更新中断关着，写 1 的时候就放开了，英文全名写的是 update interrupt enable<RefLink id="2" preview="RM0008 Rev 21, 15.4.4 TIMx_DIER Bit 0 UIE：0: Update interrupt disabled, 1: Update interrupt enabled" />，寄存器本身住的地址是偏移 0x0C。EGR 咱们上一页用过，它的偏移是 0x14，UG 写 1 的时候由软件生成事件、硬件随后把它自动清掉了。三个偏移咱们并排摆成一张小表，您要查就顺手翻回来：

| 寄存器 | 偏移 | 这一页用到的位 |
| --- | --- | --- |
| TIMx_DIER | 0x0C | 位 0 UIE |
| TIMx_SR | 0x10 | 位 0 UIF |
| TIMx_EGR | 0x14 | 位 0 UG |

标志的轻重咱们在图里看：事件由计数器溢出生成，落到 SR 的 UIF 上记着，DIER 的 UIE 决定它走不走中断的路，UIE 放开了，中断请求就由 NVIC（内核里管中断的部件）接过去递了，NVIC 按向量表找到入口把程序拽了进来。

```mermaid
flowchart LR
    A["计数器溢出"] --> B["更新事件 UEV"]
    B --> C["TIMx_SR 置 UIF<br/>偏移 0x10"]
    C -->|"UIE = 0，只置标志"| D["轮询：主循环读 SR"]
    C -->|"UIE = 1，发中断请求"| E["NVIC 第 28 号中断线"]
    E --> F["向量表 0x0000_00B0"]
    F --> G["TIM2_IRQHandler"]
```

图里的 28 号与 0x0000_00B0 在这里还没有来历：28 是 TIM2 的中断在异常编号里的位置，0x0000_00B0 是它在向量表里的入口地址，出处咱们等到讲 NVIC 的节再对着 RM0008 的表 63 摆出来。

## 轮询：主循环里自己查

轮询版咱们写成两个函数。tim2_poll_start 负责把上一页的取值配进 TIM2，五步跟上一页写的那版一模一样，中断的边都没沾上。tim2_poll_wait 负责的是等：主循环里调的就是它，UIF 置起来了它才清掉标志往回走，返回值顺手带回当前的计数值。代码放在 .dsh/rewrite/scratch/03-poll-or-interrupt/ 的目录底下，编是编过了，烧录的活儿留给槽位：

```c
/* 这份文件只编不烧录，验证轮询与中断两种写法能过编译。
 * 寄存器定义来自 CMSIS 头文件 stm32f103xb.h，NVIC_EnableIRQ 来自 core_cm3.h，
 * 取值沿用上一页算好的一秒组合：PSC=6399，ARR=9999。 */
#include "stm32f103xb.h"

volatile uint32_t tim2_updates;

void tim2_poll_start(void)
{
    RCC->APB1ENR |= RCC_APB1ENR_TIM2EN;
    TIM2->PSC = 6399;         /* 64 MHz / 6400 = 10 kHz */
    TIM2->ARR = 9999;         /* 数 10000 拍溢出，1 Hz */
    TIM2->EGR = TIM_EGR_UG;   /* 软件生成一次更新事件，让两个数立刻进影子寄存器 */
    TIM2->SR  = ~TIM_SR_UIF;  /* UG 会把 UIF 带起来，顺手清掉 */
    TIM2->CR1 |= TIM_CR1_CEN; /* 开计数器 */
}

uint32_t tim2_poll_wait(void)
{
    while ((TIM2->SR & TIM_SR_UIF) == 0U) { }
    TIM2->SR = ~TIM_SR_UIF;
    return TIM2->CNT;
}
```

编译命令和反汇编咱们贴在下面。tim2_poll_start 的五步，上一页贴过的反汇编里已经有逐条相同的一份了，这里只贴新增的 tim2_poll_wait，收尾的退栈加返回那几条摘掉了，其余是 objdump 原样出来的，贴出来是为了让您对轮询落在哪几条指令上有数：

```bash
cd /home/charliechen/ST-forge/.dsh/rewrite/scratch/03-poll-or-interrupt
arm-none-eabi-gcc -mcpu=cortex-m3 -mthumb -c -DSTM32F103xB \
 -I/home/charliechen/ST-forge/third_party/STM32CubeF1/Drivers/CMSIS/Device/ST/STM32F1xx/Include \
 -I/home/charliechen/ST-forge/third_party/STM32CubeF1/Drivers/CMSIS/Include \
 poll_or_int.c -o poll_or_int.o
arm-none-eabi-objdump -d poll_or_int.o
```

```output
0000008c <tim2_poll_wait>:
  8c:	b480      	push	{r7}
  8e:	af00      	add	r7, sp, #0
  90:	bf00      	nop
  92:	f04f 4380 	mov.w	r3, #1073741824	@ 0x40000000
  96:	691b      	ldr	r3, [r3, #16]
  98:	f003 0301 	and.w	r3, r3, #1
  9c:	2b00      	cmp	r3, #0
  9e:	d0f8      	beq.n	92 <tim2_poll_wait+0x6>
  a0:	f04f 4380 	mov.w	r3, #1073741824	@ 0x40000000
  a4:	f06f 0201 	mvn.w	r2, #1
  a8:	611a      	str	r2, [r3, #16]
  aa:	f04f 4380 	mov.w	r3, #1073741824	@ 0x40000000
  ae:	6a5b      	ldr	r3, [r3, #36]	@ 0x24
  b0:	4618      	mov	r0, r3
```

tim2_poll_wait 的循环体值得您念一遍，数出来是五条指令：mov.w 把 SR 的基地址装进寄存器，ldr 到加 16 的位置把整个 SR 读回来，and.w 把出 UIF 以外的位全滤掉，cmp 加 beq.n 在事件没来的时候跳回 mov.w 那行接着读。beq.n 跳回的落点是 92，入口前面 90 的 nop 和循环后面的 aa、b0 都不在圈里。CPU 在原地转它的圈，其余的活儿一件都干不了。所以轮询合用的场合，是主循环不忙而周期到了顺手查一眼就够的场景，LED 一秒一翻的活儿它干得很稳。

## 开中断：HAL 的两个函数只差一步

中断版的定时器侧，HAL 写好了两个函数，咱们把源码摆在一起看。HAL_TIM_Base_Start 做的事只有一件，它借 __HAL_TIM_ENABLE 的手，把 CR1 的 CEN 置了起来。HAL_TIM_Base_Start_IT 比 Start 多的只有 __HAL_TIM_ENABLE_IT 这一句，它展开是把 DIER 或上 TIM_IT_UPDATE 的动作，而 TIM_IT_UPDATE，就是 UIF 对应的位<RefLink id="3" preview="stm32f1xx_hal_tim.c, HAL_TIM_Base_Start_IT, __HAL_TIM_ENABLE_IT(htim, TIM_IT_UPDATE), stm32f1xx_hal_tim.h 里它展开成把 INTERRUPT 或进 DIER 的写法" />。两个函数的差别就这一句，多出来的 DIER UIE 把事件接上了中断请求的线。

定时器侧开了还不够，收不收的关卡在 NVIC 手里，刚才图里递请求的就是它。咱们在[异常与中断站](../../04-exceptions/)跟它打过照面，向量表与中断怎么接的底子，[向量表与中断入口](../../04-exceptions/01-exception-model/02-vector-table)那页铺过了。TIM2 的中断排在第 28 号，RM0008 的 10.1.2 节表 63 给这一行写的信息是：它的位置是 28，入口地址定的是 0x0000_00B0，名字写的是 TIM2 全局中断<RefLink id="4" preview="RM0008 Rev 21, 10.1.2 Table 63, Vector table for other STM32F10xxx devices：28, TIM2, TIM2 global interrupt, 0x0000_00B0" />。CMSIS 头文件 stm32f103xb.h 里同这个数的是 TIM2_IRQn = 28，启动代码和手册的表能对上的就是它。

NVIC 放行的动作是往它的中断使能寄存器 ISER 写一个位，ISER 住的地址在内核私有外设总线上的 0xE000E100。这个地址轮不到咱们背，CMSIS 给了函数 NVIC_EnableIRQ，core_cm3.h 里展开是一句往 ISER 写 1 左移 28 位的代码。咱们 scratch 里那版的中断启动函数这样写，定时器那五步的取值同轮询版，NVIC 与 DIER 两步咱们插在清 SR 之后、开 CR1 之前：

```c
void tim2_it_start(void)
{
    RCC->APB1ENR |= RCC_APB1ENR_TIM2EN;
    TIM2->PSC = 6399;
    TIM2->ARR = 9999;
    TIM2->EGR = TIM_EGR_UG;
    TIM2->SR  = ~TIM_SR_UIF;
    NVIC_EnableIRQ(TIM2_IRQn);
    TIM2->DIER |= TIM_DIER_UIE;
    TIM2->CR1 |= TIM_CR1_CEN;
}
```

Start 与 Start_IT 两个函数的真身，模板固件里没有（main.c 只用了 HAL_Delay 和 GPIO），所以咱们把 HAL 的 stm32f1xx_hal_tim.c 单独编了一份对象文件，拿 objdump 把 Start_IT 反了出来（函数收尾的退栈指令摘掉了，其余是 objdump 原样出来的）。中间动 DIER 的是 0x26a、0x270、0x274 三条，咱们对着摘录把它们连起来念：三条合起来做的就是读 DIER、把 1 或进去、再写回去的活儿，夹在中间的 26c、26e 两条是把栈上的句柄指针重新装了一遍（objdump 打印的偏移 12 是十进制，也就是十六进制的 0x0C），末尾几条 cmp 是它在数这个句柄挂的是不是 TIM1 与 TIM2 这几个合法实例：

```bash
cd /home/charliechen/ST-forge/.dsh/rewrite/scratch/03-poll-or-interrupt
arm-none-eabi-gcc -mcpu=cortex-m3 -mthumb -c -DSTM32F103xB -DUSE_HAL_DRIVER \
 -I/home/charliechen/ST-forge/project/0_template/firmware \
 -I/home/charliechen/ST-forge/third_party/STM32CubeF1/Drivers/STM32F1xx_HAL_Driver/Inc \
 -I/home/charliechen/ST-forge/third_party/STM32CubeF1/Drivers/STM32F1xx_HAL_Driver/Inc/Legacy \
 -I/home/charliechen/ST-forge/third_party/STM32CubeF1/Drivers/CMSIS/Device/ST/STM32F1xx/Include \
 -I/home/charliechen/ST-forge/third_party/STM32CubeF1/Drivers/CMSIS/Include \
 stm32f1xx_hal_tim.c -o stm32f1xx_hal_tim.o
arm-none-eabi-objdump -d --disassemble=HAL_TIM_Base_Start_IT stm32f1xx_hal_tim.o
```

```output
00000248 <HAL_TIM_Base_Start_IT>:
 266:	687b      	ldr	r3, [r7, #4]
 268:	681b      	ldr	r3, [r3, #0]
 26a:	68da      	ldr	r2, [r3, #12]
 26c:	687b      	ldr	r3, [r7, #4]
 26e:	681b      	ldr	r3, [r3, #0]
 270:	f042 0201 	orr.w	r2, r2, #1
 274:	60da      	str	r2, [r3, #12]
 276:	687b      	ldr	r3, [r7, #4]
 278:	681b      	ldr	r3, [r3, #0]
 27a:	4a19      	ldr	r2, [pc, #100]	@ (2e0 <HAL_TIM_Base_Start_IT+0x98>)
 27c:	4293      	cmp	r3, r2
 2e0:	40012c00 	.word	0x40012c00
```

（中间省掉的行没有动过内容。）上面的三条读写咱们对过了，它们就是 HAL 比 Start 多出来的那一步，做的正是读 DIER、或上 1、再写回去的活儿。

NVIC 那一步的落点，咱们自己编的 poll_or_int.o 的反汇编里看得最真（tim2_it_start 摘的是 movs 与 bl 那两行，__NVIC_EnableIRQ 摘的是写 ISER 的那几条，其余的指令没有动过。）tim2_it_start 的反汇编里，ee 那行的 movs 把 28 号送进了 r0，f0 那行的 bl 跳去开了闸：

```output
000000b8 <tim2_it_start>:
  ee:	201c      	movs	r0, #28
  f0:	f7ff ff86 	bl	0 <__NVIC_EnableIRQ>
```

接住跳的那一头，函数内部的 str.w 落点在字池里躺着 0xe000e100，咱们一眼就能认出它是 ISER 的地址。按 CMSIS 的算法，28 右移 5 位得到的是组号 0，1 左移 28 写的正是 ISER[0] 的第 28 位：

```output
00000000 <__NVIC_EnableIRQ>:
  1e:	095b      	lsrs	r3, r3, #5
  26:	f841 2023 	str.w	r2, [r1, r3, lsl #2]
  34:	e000e100 	.word	0xe000e100
```

## 中断入口里为什么头一句就得清标志

中断版的处理函数咱们写成这样，头一件要做的事就是把 UIF 清掉，清完了才轮到干活：

```c
volatile uint32_t tim2_updates;

void TIM2_IRQHandler(void)
{
    TIM2->SR = ~TIM_SR_UIF;
    tim2_updates++;
}
```

清标志为什么排第一，咱们把机关一层层讲明白。UIF 在 SR 里的属性是 rc_w0，写 0 的时候才清，写 1 的时候它纹丝不动，所以 SR = ~TIM_SR_UIF 这句写出去的 UIF 位是 0，清的正是它，其余的位全是 1，碰不着别的标志。事件发生的时候硬件把 UIF 置起，这个置起就是 NVIC 眼里的中断来源，NVIC 把程序拽进了 TIM2_IRQHandler 之后，SR 里那个 1 还好好地待着。咱们要是只顾着翻灯不清标志，等处理函数返回了，NVIC 看到中断来源还挂着同一样的事件，立刻又把程序拽了回去，主循环就被永久地晾在一边了。

HAL 自己的处理函数把这层次序写得更明白。HAL_TIM_IRQHandler 开头把 DIER 和 SR 各读了一份，往下每个事件分支的头一步判的是标志，头二步判的是使能，两条都真了才动手，更新事件的分支清完了 TIM_FLAG_UPDATE，才去调它的回调函数<RefLink id="5" preview="stm32f1xx_hal_tim.c, HAL_TIM_IRQHandler, 开头把 DIER 读进了 itsource, 把 SR 读进了 itflag, 更新事件的分支, 清了 TIM_FLAG_UPDATE 之后, 才调用了它的回调, 它的名字是 HAL_TIM_PeriodElapsedCallback" />。清在前头的写法还有个好处，回调干活的当口新事件到了也能把它记成新的一次。咱们 scratch 里 TIM2_IRQHandler 的反汇编也跟这个次序对上了，它的头一条指令就是写 SR：

```output
0000011c <TIM2_IRQHandler>:
 120:	f04f 4380 	mov.w	r3, #1073741824	@ 0x40000000
 124:	f06f 0201 	mvn.w	r2, #1
 128:	611a      	str	r2, [r3, #16]
 12a:	4b04      	ldr	r3, [pc, #16]	@ (13c <TIM2_IRQHandler+0x20>)
 12e:	3301      	adds	r3, #1
```

入口名字这一头也有个值得您看的真身。向量表里装 TIM2 的那一行，启动文件 startup_stm32f103xb.s 里写的是 .word TIM2_IRQHandler，这个符号的性质是弱定义，没人写同名函数的时候它指向 Default_Handler<RefLink id="6" preview="startup_stm32f103xb.s 的向量表一行写 .word TIM2_IRQHandler, 这一行是弱定义的, 没人写的时候指向 Default_Handler" />。黄金模板固件没写过定时器的中断，咱们拿 nm 看它的符号表，TIM2_IRQHandler 真的在表里，它的地址是 0x0800021c，跟其他一堆没人写的入口一起落在 Default_Handler 上：

```bash
.dsh/rewrite/tools/firmware_probe.sh nm | grep -i "TIM2_IRQHandler"
```

```output
0800021c W TIM2_IRQHandler
```

W 的意思就是弱符号。这行输出告诉咱们，向量表的格子是一直在的，28 号中断一上电就有去处了。咱们在别的文件里写一个 void TIM2_IRQHandler(void)，链接器就会拿咱们的函数把弱符号顶掉，入口从此指向您的函数。哪天处理函数忘了写而中断的闸开了，程序就会掉进 Default_Handler 的死循环里出不来，在板子上见着这样的冻住，就往中断的闸开了而入口没换的方向去查。

::: warning
两道闸都开了，中断才真的进来：定时器侧 DIER 的 UIE，NVIC 侧 ISER 对应的位。HAL 帮您把定时器那一步包了，您只调 HAL_TIM_Base_Start_IT 还不够，还得补上 HAL_NVIC_EnableIRQ(TIM2_IRQn) 的调用，裸寄存器的写法就是上面 tim2_it_start 那两行。只开了一道闸的现象是事件照常发生而 UIF 照常置起，中断却偏偏进不来。
:::

## 两条路怎么选

到了您选边的时候，笔者的答案是：主循环本来就闲的场合用轮询，主循环有别的正经事要干的话、或者要省电的场合就用中断。理由都能落回这一页贴过的反汇编上。轮询的 tim2_poll_wait 是五条指令的死循环，好处是它的路径短，没有上下文保存的开销，坏处是等待期间什么都做不了，事件来早了白转、来晚了才看见。改用中断的话，事件没来的时间里主循环想干什么干什么，进了中断的那一下才付压栈与返回的开销，您在手册里能对到的栈帧有八个数据字，由硬件自动压（PM0056 的 2.3.7 节 Exception entry and return 写的就是这套机制<RefLink id="7" preview="PM0056 Rev 7, 2.3.7 Exception entry and return：栈帧是八个数据字，R0-R3、R12、返回地址、PSR、LR，压栈的同时处理器做向量取指" />），具体花多少拍咱们没给数，因为手头的四份手册文本里都没翻到写明周期数的原文。WFI 睡下去等事件的话处理器进了睡眠模式，时钟一停省电就跟着来了（PM0056 的 2.5 节 Power management 与 WFI 小节写的<RefLink id="8" preview="PM0056 Rev 7, 2.5 Power management：睡眠模式降低功耗，睡眠模式停掉处理器时钟，WFI 小节写执行 WFI 立即进入睡眠模式、停止执行指令" />），这套等法咱们在[EXTI 边沿中断](../02-gpio-input-and-button/04-exti-edge-interrupt)那页用过一回，咱们在那页的主循环只剩一条 `__WFI()`。周期要准的话也有个上限要记得：中断响应加压栈再加您处理函数的耗时，加起来的总时长得比周期短，翻一次灯要一秒的话宽裕得很，要是以后拿定时器出几微秒的节拍的话，这笔时间就得算在前面了。

LED 的固定周期翻转，咱们两条路都值得亲手走一遍。轮询版是把 tim2_poll_wait 塞进主循环的，等到返回了就翻一次 PC13。中断版把翻灯的活儿挪进 TIM2_IRQHandler 就行了。

::: details 实验记录（待补）
验证层：真板（咱们手里的开发板，现象用眼睛看灯的节奏，间隔咱们拿逻辑分析仪或秒表量）。
要观察什么：咱们把轮询版和中断版分别烧进板子，各让 PC13 上的 LED 翻转，量的就是翻转间隔，中断版另把 tim2_updates 读了出来，数出来的数目对着秒表核。
预期现象：两版的间隔都应当是一秒，理由咱们上一页算过了，64 MHz 除以 6400 与 10000 的组合恰是 1 Hz。中断版要是漏了清 UIF 或者漏了 NVIC 那一步，咱们应当看到灯只翻一次就停，或者一次都不动了。
手册依据：RM0008 Rev 21 的 15.4.4 与 15.4.5 节定的是 DIER 与 SR 的行为，10.1.2 节的表 63 定的是 TIM2 的 28 号位置，入口定的是 0x0000_00B0。
记录：待填的模板，咱们还没在开发板上验证过。
:::

两条路这一页都走完了，接事件的写法您也都会了。数拍子只是定时器的第一样本事，您把计数器配上输出通道，硬件就能自己翻引脚出方波给您看。配上输入通道的话，它还能量出一路脉冲的宽度。这些是[扩展：PWM 与输入捕获](./04-pwm-and-capture)那一页的正题。

<ReferenceCard>
  <ReferenceItem
    id="1"
    author="STMicroelectronics"
    title="RM0008: STM32F101xx, STM32F102xx, STM32F103xx, STM32F105xx and STM32F107xx reference manual"
    publisher="ST"
    chapter="15.4.5 TIMx status register (TIMx_SR)"
    quotes="Bit 0 UIF: Update interrupt flag. This bit is set by hardware on an update event. It is cleared by software. || 1: Update interrupt pending."
  />
  <ReferenceItem
    id="2"
    author="STMicroelectronics"
    title="RM0008: STM32F101xx, STM32F102xx, STM32F103xx, STM32F105xx and STM32F107xx reference manual"
    publisher="ST"
    chapter="15.4.4 TIMx DMA/Interrupt enable register (TIMx_DIER)"
    quotes="Bit 0 UIE: Update interrupt enable. 0: Update interrupt disabled. 1: Update interrupt enabled."
  />
  <ReferenceItem
    id="3"
    author="STMicroelectronics"
    title="STM32CubeF1 HAL driver, stm32f1xx_hal_tim.c and stm32f1xx_hal_tim.h"
    publisher="ST"
    chapter="HAL_TIM_Base_Start_IT 与宏 __HAL_TIM_ENABLE_IT"
    quotes="__HAL_TIM_ENABLE_IT(htim, TIM_IT_UPDATE)，注释写 Enable the TIM Update interrupt"
  />
  <ReferenceItem
    id="4"
    author="STMicroelectronics"
    title="RM0008: STM32F101xx, STM32F102xx, STM32F103xx, STM32F105xx and STM32F107xx reference manual"
    publisher="ST"
    chapter="10.1.2 Interrupt and exception vectors, Table 63"
    quotes="Table 63. Vector table for other STM32F10xxx devices || 28, 35, settable, TIM2, TIM2 global interrupt, 0x0000_00B0"
  />
  <ReferenceItem
    id="5"
    author="STMicroelectronics"
    title="STM32CubeF1 HAL driver, stm32f1xx_hal_tim.c"
    publisher="ST"
    chapter="HAL_TIM_IRQHandler"
    quotes="TIM Update event 分支在调用 HAL_TIM_PeriodElapsedCallback(htim) 之前执行了 __HAL_TIM_CLEAR_FLAG(htim, TIM_FLAG_UPDATE)"
  />
  <ReferenceItem
    id="6"
    author="Arm Ltd. and STMicroelectronics"
    title="CMSIS core_cm3.h 与启动文件 startup_stm32f103xb.s（STM32CubeF1）"
    publisher="Arm / ST"
    chapter="__NVIC_EnableIRQ 与向量表"
    quotes="NVIC->ISER[(((uint32_t)IRQn) >> 5UL)] = (uint32_t)(1UL << (((uint32_t)IRQn) & 0x1FUL)) || .word TIM2_IRQHandler || .weak TIM2_IRQHandler"
  />
  <ReferenceItem
    id="7"
    author="STMicroelectronics"
    title="PM0056: STM32F10xxx Cortex-M3 programming manual"
    publisher="ST"
    chapter="2.3.7 Exception entry and return"
    quotes="The stack frame contains eight data words: R0-R3, R12, Return address, PSR, LR || In parallel to the stacking operation, the processor performs a vector fetch that reads the exception handler start address from the vector table"
  />
  <ReferenceItem
    id="8"
    author="STMicroelectronics"
    title="PM0056: STM32F10xxx Cortex-M3 programming manual"
    publisher="ST"
    chapter="2.5 Power management 与其中的 Wait for interrupt 小节"
    quotes="The STM32 and Cortex-M3 processor sleep modes reduce power consumption. Sleep mode stops the processor clock || The wait for interrupt instruction, WFI, causes immediate entry to sleep mode"
  />
</ReferenceCard>
