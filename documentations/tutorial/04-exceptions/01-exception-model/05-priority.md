---
title: 抢占级别、子级别与中断控制器寄存器
description: 两个中断同时到谁先进、处理函数跑到一半还能不能再被打断、这些次序写在哪几位里。AIRCR 的分组位、SHPR 与 NVIC 级别寄存器的布局，连同咱们固件里 HAL 真写进去的数。
chapter: 4
order: 5
tags:
  - blue-pill
  - cortex-m3
  - interrupt
difficulty: intermediate
---

# 抢占级别、子级别与中断控制器寄存器

[上一页](./04-return-and-tail-chaining)咱们把异常返回、咬尾和迟到读过了，硬件省周期的机关咱们都认了脸。可是您还记得吗，有一件事前面两页一直绕着它走了半天：两场异常同时来了，处理器凭什么挑其中的一场？一场处理函数跑到一半了，另一场来了，它有没有资格把前面的打断？这些问题归 NVIC（嵌套向量中断控制器，中断进来的第一关）管的级别机制裁决，咱们在[名单那一页](./01-exception-list)已经见过“数值小的级别高”的原则，这里要往下追问的就多了：级别数值在咱们这颗芯片上只有几位、能表达几档，怎么切成能抢的和只排队的两部分，判次序的位又写在哪些寄存器里。这一页咱们把这几问拿手册和反汇编一样一样数出来。

## 两个问题，手册各给一句

两个中断同时到咱们眼前，谁进？Armv7-M 架构手册（ARM DDI 0403E.e）B1.5.4 的头一句话就答了，谁报的级别数值小，处理器就早早把它办了<RefLink id="1" preview="ARM DDI 0403E.e, B1.5.4" />。您要是追问两场异常数值一样怎么办，手册接着给了同分的裁法：好几场挂起异常在同一个级别上等着的，异常号小的得到服务。

咱们再问一句：您正在跑的处理函数，还能不能被别的打断？手册的答案还是能，不过条件得数清楚了。PM0056 的 2.3.5 节把边界画得很齐：级别更高的异常来了，它就把正在跑的处理函数抢下来，新处理函数叠在老处理函数的身上，咱们把叠起来的场面叫嵌套异常。来的异常要是跟正在处理的那一场同级，异常号的大小在这里不起作用，您放心，它照样不抢咱们的场子，新中断的状态改成了挂起，老老实实地排队等着<RefLink id="2" preview="PM0056 Rev 7, 2.3.5" />。咱们把两条判法合起来画成一张判断图，您对照着读：

```mermaid
flowchart TB
    A["新异常挂起了"] --> B{"组级别比当前<br/>执行级别高吗？"}
    B -- "高" --> C["抢占：再压八个字，<br/>进新的处理函数（嵌套）"]
    B -- "不高" --> D["只能挂起排队"]
    D --> E{"跟在场的一样档？"}
    E -- "子级别高" --> F["排队伍前头，<br/>等当前处理函数交还"]
    E -- "子级别也同" --> G["异常号小的得到服务"]
```

图里执行级别这个词值得咱们停一下。架构手册给它下的定义是，咱们手上没有异常在场的代码跑在最低一档，比一切可配置的级别都要低。有异常在场了，执行级别取所有活跃异常里最高的那一级。这么定义对咱们有个好处，您碰到的嵌套层数越深，执行级别也就跟着水涨船高了，后面能插进来的候选就越少，叠了好几场的次序也不会乱。

## 十六档，拿宏算给您看

级别数值的宽度是八位，可一颗芯片真用几位是芯片厂自己定的。架构手册里写明白了，档数是实现定义的 8 到 256 之间的 2 的幂，实现给的位数少了，八位字段里低位的几位读出来全是零<RefLink id="1" preview="ARM DDI 0403E.e, B1.5.4 Table B1-6" />。那咱们这颗 STM32F103 给了几位呢？头文件的答案在 stm32f103xb.h 第 51 行：

```c
#define __NVIC_PRIO_BITS           4U       /*!< STM32 uses 4 Bits for the Priority Levels    */
```

STM32F103 用的是四位。咱们拿这个宏当场算一下，档数就是 2 的 4 次方，(1UL << __NVIC_PRIO_BITS) 咱们算出来是 16，所以可配置的级别是 0 到 15 一共十六档，PM0056 的 2.3.5 也是这么写的<RefLink id="2" />。您往后写代码时给一个 5，寄存器里记的其实是它站在这十六档里的位置，低位的四位是空架子，读了也是零。

这个 4 在 core_cm3.h 第 1842 行还有一处要紧的用法：CMSIS 给 SysTick 配默认级别时写的是 (1UL << __NVIC_PRIO_BITS) - 1UL，咱们算一下是 15，十六档里最低的级别。谁都不配的时候，所有的异常全是 0，全挤在最高的一档上，系统一忙起来就分不出轻重了，所以把节拍中断塞到最末档是常见做法，您在别人的工程里会常碰见它。

## 组级别与子级别：分组位决定怎么切

十六档不够用的时候，架构允许咱们把八位字段切成两半，高位的半截叫组级别（group priority），它管的是抢占，低位的半截叫子级别（subpriority），它管的是同组内部的排队次序<RefLink id="1" />。切法归 AIRCR（应用中断与复位控制寄存器）的 PRIGROUP 字段管，这个寄存器住在咱们常打交道的系统控制块里，它指明的是八位里低几位划给子级别<RefLink id="3" preview="ARM DDI 0403E.e, B3.2.6 AIRCR" />。

落到咱们这颗只有高四位实装的芯片上，ST 把每档切法列成了表，PM0056 的 4.4.5 节（表 45）只剩这几行有内容，咱们搬过来：

| PRIGROUP | 组级别用的位 | 子级别用的位 | 组数 | 子级数 |
| --- | --- | --- | --- | --- |
| 0b011 | [7:4] | 无 | 16 | 1 |
| 0b100 | [7:5] | [4] | 8 | 2 |
| 0b101 | [7:6] | [5:4] | 4 | 4 |
| 0b110 | [7] | [6:4] | 2 | 8 |
| 0b111 | 无 | [7:4] | 1 | 16 |

PRIGROUP 写 0 到 2 的几档表里没有，因为它们会把子级别的位划进低四位里去，而低四位在这颗芯片上根本没实装，切出来的子级别永远是零，效果跟 0b011 是完全一样的。所以咱们实际可选的，就是从十六组、没有子级到一组、十六级子级的五档了，您按自己工程要几组几级来挑。

子级别跟抢占的关系，PM0056 的 2.3.6 有一句明确的话：只有组级别决定中断异常的抢占，同组的处理函数正跑着，同组的谁来都不抢<RefLink id="2" preview="PM0056 Rev 7, 2.3.6" />。同组里挂起了好几个，子级别定的是它们谁得到服务，连子级别也一样的话，异常号小的就排在前面。您可以把组级别理解成能不能插队，子级别理解成同一队里站的位置，站得再靠前的位置，也得等当前这场的处理函数交还。

HAL 在这里备了一个容易误会的东西，咱们得提醒您。stm32f1xx_hal_cortex.h 里的 NVIC_PRIORITYGROUP_4，它的值是 0x3，意思就是四个位归了抢占，零个位留给的是子级别<RefLink id="5" preview="stm32f1xx_hal_cortex.h NVIC_PRIORITYGROUP_4" />。名字里的数字数的是抢占位的个数，PRIGROUP 字段里写的却是 3，两套数对不上您的直觉，您查寄存器时别拿宏名去猜位值。

## 这些次序写在哪几位：寄存器的地址与布局

判级别的家当住在两片地址里，咱们一片一片看。系统控制块的这一片，它的基址是 0xE000ED00，跟级别直接相关的有几个。ICSR（中断控制与状态寄存器）的偏移是 0x04，合起来就是 0xE000ED04 了，咱们想手动把 SysTick 或 PendSV 挂起、或者看当前正在处理哪个异常（装这个号的字段叫 VECTACTIVE），要走的就是它<RefLink id="5" preview="PM0056 Rev 7, 4.4.3 SCB_ICSR" />。AIRCR 的偏移是 0x0C，合起来就是 0xE000ED0C 了，分组位 PRIGROUP 住在它的第 10 到 8 位，咱们写它时必须在高位写入口令 0x5FA，口令不对的话整个写入就被处理器忽略了<RefLink id="4" />。三个系统处理函数的级别寄存器 SHPR1 到 SHPR3 从偏移 0x18 开始，一个字节管的是一场系统异常，MemManage、BusFault、UsageFault 的在 SHPR1，SVCall 的在 SHPR2，PendSV 和 SysTick 的在 SHPR3<RefLink id="6" preview="ARM DDI 0403E.e, B3.2.10 到 B3.2.12" />。哪些异常的级别归 SHPR 管、状态归哪里查，架构手册的 B1.5.13 归拢过一遍，咱们核对时翻它就够。

外设中断的级别住另一片，咱们接着看。NVIC 寄存器块的基址是 0xE000E100，咱们要的级别寄存器 NVIC_IPR0 到 NVIC_IPR20 在块内偏移 0x300 往后排，合起来是从 0xE000E400 起的。[名单那一页](./01-exception-list)数过的 IRQ0 到 IRQ42 一共 43 路外设中断，每路在表里占的是一个字节<RefLink id="7" preview="PM0056 Rev 7, 表 44" />。NMI、HardFault、复位三样固定级别的异常没有字节，它们 -2、-1 和更高的地位是电路给的，咱们找不到任何寄存器去改它。

## 咱们固件里真写进去的数

光看寄存器清单咱们还不放心，咱们把黄金模板固件反汇编出来，看 HAL 开机时真写了什么。HAL_Init 里跟级别有关的有两步，咱们对着看：

```bash
.dsh/rewrite/tools/firmware_probe.sh objdump -d --disassemble=HAL_Init
```

```output
08000274 <HAL_Init>:
 8000274:	4a07      	ldr	r2, [pc, #28]	@ (8000294 <HAL_Init+0x20>)
 8000276:	b508      	push	{r3, lr}
 8000278:	6813      	ldr	r3, [r2, #0]
 800027a:	2003      	movs	r0, #3
 800027c:	f043 0310 	orr.w	r3, r3, #16
 8000280:	6013      	str	r3, [r2, #0]
 8000282:	f000 f82d 	bl	80002e0 <HAL_NVIC_SetPriorityGrouping>
 8000286:	200f      	movs	r0, #15
 8000288:	f7ff ffcc 	bl	8000224 <HAL_InitTick>
 800028c:	f7ff ffc8 	bl	8000220 <HAL_MspInit>
 8000290:	2000      	movs	r0, #0
 8000292:	bd08      	pop	{r3, pc}
```

第一条调用把 r0 装成了 3 再跳进 HAL_NVIC_SetPriorityGrouping，这个 3 就是 NVIC_PRIORITYGROUP_4 的值，HAL_Init 的源码（stm32f1xx_hal.c 第 157 行）里写的正是它<RefLink id="8" preview="stm32f1xx_hal.c HAL_Init" />。第二条调用之前 r0 装的是 15，也就是节拍中断的级别，配置头文件里 TICK_INT_PRIORITY 的定义是 0x0F<RefLink id="8" preview="stm32f1xx_hal_conf.h TICK_INT_PRIORITY" />。分组函数的反汇编咱们接着看：

```bash
.dsh/rewrite/tools/firmware_probe.sh objdump -d --disassemble=HAL_NVIC_SetPriorityGrouping
```

```output
080002e0 <HAL_NVIC_SetPriorityGrouping>:
 80002e0:	f64f 0cff 	movw	ip, #63743	@ 0xf8ff
 80002e4:	4906      	ldr	r1, [pc, #24]	@ (8000300 <HAL_NVIC_SetPriorityGrouping+0x20>)
 80002e6:	0203      	lsls	r3, r0, #8
 80002e8:	68ca      	ldr	r2, [r1, #12]
 80002ea:	f403 63e0 	and.w	r3, r3, #1792	@ 0x700
 80002ee:	ea02 020c 	and.w	r2, r2, ip
 80002f2:	4313      	orrs	r3, r2
 80002f4:	f043 63bf 	orr.w	r3, r3, #100139008	@ 0x5f80000
 80002f8:	f443 3300 	orr.w	r3, r3, #131072	@ 0x20000
 80002fc:	60cb      	str	r3, [r1, #12]
 80002fe:	4770      	bx	lr
 8000300:	e000ed00 	.word	0xe000ed00
```

最后写出去的数，咱们当场拼一下。r0 里的值是 3，咱们把它左移 8 位再跟 0x700 一与，剩下的就是 0x300，正是 PRIGROUP 字段在 bits[10:8] 的位置<RefLink id="3" />。0xe000ed00 是系统控制块的基址，str 指令写的地址是基址加 12 号偏移，正是 0x0C 的 AIRCR。咱们把 0x5f80000 和 0x20000 两次或上去，合起来的口令就是 0x05FA0000，口令 0x5FA 坐的正是 bits[31:16]。咱们三样一合计，写进 0xE000ED0C 的值是 0x05FA0300。您要是把这个寄存器读回来，看到的是 0xFA05 这个数，因为 AIRCR 里装口令的那片位叫 VECTKEYSTAT，口令在 32 位里住的是高半边，所以咱们读到的字节序就对调了。咱们拿它跟 PM0056 里 AIRCR 复位值 0xFA050000 一比，对上了同一个口令的格式。

SysTick 那一档怎么设的，咱们看 HAL_InitTick：

```bash
.dsh/rewrite/tools/firmware_probe.sh objdump -d --disassemble=HAL_InitTick
```

```output
08000224 <HAL_InitTick>:
 8000224:	f44f 737a 	mov.w	r3, #1000	@ 0x3e8
 8000228:	b510      	push	{r4, lr}
    （输出截取：800022a 到 8000240 是定时配置，与本页无关，略去）
 8000242:	b908      	cbnz	r0, 8000248 <HAL_InitTick+0x24>
 8000244:	2c0f      	cmp	r4, #15
 8000246:	d902      	bls.n	800024e <HAL_InitTick+0x2a>
 8000248:	2001      	movs	r0, #1
 800024a:	b002      	add	sp, #8
 800024c:	bd10      	pop	{r4, pc}
 800024e:	4602      	mov	r2, r0
 8000250:	9001      	str	r0, [sp, #4]
 8000252:	4621      	mov	r1, r4
 8000254:	f04f 30ff 	mov.w	r0, #4294967295	@ 0xffffffff
 8000258:	f000 f854 	bl	8000304 <HAL_NVIC_SetPriority>
 800025c:	4b04      	ldr	r3, [pc, #16]	@ (8000270 <HAL_InitTick+0x4c>)
 800025e:	9801      	ldr	r0, [sp, #4]
 8000260:	601c      	str	r4, [r3, #0]
 8000262:	b002      	add	sp, #8
 8000264:	bd10      	pop	{r4, pc}
 8000266:	bf00      	nop
 8000268:	20000004 	.word	0x20000004
 800026c:	20000000 	.word	0x20000000
 8000270:	20000008 	.word	0x20000008
```

咱们看 `cmp r4, #15` 加 `bls` 两条指令，它们就是源码里 if (TickPriority < (1UL << __NVIC_PRIO_BITS)) 的化身：传入的级别超过 15 就报错返回，因为十六档之外的格子根本不存在。它通过了之后接着调了 HAL_NVIC_SetPriority，r0 装的是 0xffffffff，也就是 SysTick 异常的异常号 -1。Cortex-M3 的 TRM 在 5.3.1 节交代过，级别写进中断级别寄存器的 PRI_N 字段，数值 0 是最高的、255 是最低的，软件指定的档盖过中断号天生的次序<RefLink id="9" preview="ARM DDI 0337E, 5.3.1" />。SysTick 的号是负的，所以这一档落进 SHPR3 那个字节，不进 NVIC 的 IPR 表。

## 一个编码例子，现算现验

咱们写驱动时给的是抢占第 5 档、子级第 3 档这样的语义值，真正写进寄存器的字节要经过一次拼位。CMSIS 的 NVIC_EncodePriority 干的就是这个活，core_cm3.h 第 1686 行的实现按分组算出抢占占几位、子级占几位，再把两个数拼成了一个字节交出去<RefLink id="10" preview="core_cm3.h NVIC_EncodePriority" />。笔者照它的源码抄了个纯 Python 版，笔者在电脑上算两个例子给您看：

```bash
cd .dsh/rewrite/scratch/05-priority
python3 encode.py
```

```output
PriorityGroup=0: preempt_bits=4, sub_bits=0
PriorityGroup=3: preempt_bits=4, sub_bits=0
PriorityGroup=7: preempt_bits=0, sub_bits=4
NVIC_EncodePriority(3, 5, 0) = 5, preempt_bits=4, sub_bits=0
register byte value = 5 << 4 = 0x50
NVIC_EncodePriority(7, 0, 13) = 13, preempt_bits=0, sub_bits=4
register byte value = 0xD0
```

头一行例子走的就是咱们固件的配置，PRIGROUP 的值是 3，抢占占满了四位，抢占第 5 档编码出来的字节就是 0x50。您把它跟前面 HAL 写进 SysTick 的字节放一起看，是同一套移位的手法，咱们把 15 左移 4 位，得到的正是 0xF0。第二行咱们换成 PRIGROUP 7，四位全归了子级别，抢占的位数是零，组内第 13 级编码出来的字节是 0xD0。您哪天改了 HAL_SetTickPriority 却感觉不到抢占变化，就照这套位数查一遍您手上的配置，多半是分组档位跟心里想的差着一档。

嵌套中断叠了好几层时，每场的级别和活跃状态怎么从调试器里读出来，这题本教程就不往下铺了。您真要查的话，ICSR 里的 VECTACTIVE 咱们前面刚认过，再配上 SHCSR（系统处理控制与状态寄存器）里的活跃位，就够您数清每一场了。[故障取证](./07-fault-forensics)那一页管的是另一类现场，那里教咱们怎么从 CFSR、HFSR 这些故障寄存器里把出事时的记录抠出来，这里咱们一句话带过就好。

处理函数本身怎么写才配得上这套机制，volatile 该加在哪、函数为什么得短小，[下一页](./06-handler-in-c)咱们接着走。

电脑上咱们已经核过了寄存器的布局和 HAL 真写的值，可是低档处理函数正跑着、高档中断真把它打断、栈里叠出两组八个字这样的场面，得在真正的开发板上让两场中断撞一次时序才能看到。咱们把观察的办法留在这儿：

::: details 实验记录（待补）
验证层：真板（咱们手里的 Blue Pill 加调试器，配上两个定时器中断的时序来看）。
要观察什么：咱们在一路低档处理函数里放个断点，让另一路高档中断挂到它的上面，停下之后咱们读一次 SP，咱们从 SP 起数出两组栈帧来，再读 ICSR 里的 VECTACTIVE。
预期现象：咱们应当看到栈里叠着两份八个字的帧，VECTACTIVE 显示的是高档那场的异常号，高档的处理函数返回之后，低档那场就从栈里接了回去。
手册依据：Armv7-M 架构手册 ARM DDI 0403E.e 的 B1.5.4 节，只有级别更高的才能抢在别人的前头，栈帧的布局写在 B1.5.6。
记录：咱们还没在开发板上验证过，模板咱们留在这儿，等板子接上了咱们填。
:::

<ReferenceCard>
  <ReferenceItem
    id="1"
    author="Arm Limited"
    title="Armv7-M Architecture Reference Manual, ARM DDI 0403E.e"
    publisher="Arm"
    year="2021"
    chapter="B1.5.4 Exception priorities and preemption"
    quotes="lower numbers take precedence || only an exception with a higher priority can preempt it || The group priority field defines the priority for preemption ... uses the subpriority field to resolve priority within the group || 4 priority bits: 16 priority levels ... low-order bits are RAZ"
  />
  <ReferenceItem
    id="2"
    author="STMicroelectronics"
    title="PM0056: STM32F10x Cortex-M3 programming manual"
    publisher="ST"
    year="2018"
    chapter="2.3.5 / 2.3.6"
    quotes="Configurable priority values are in the range 0-15 || the handler is not preempted ... the status of the new interrupt changes to pending || Only the group priority determines preemption of interrupt exceptions"
  />
  <ReferenceItem
    id="3"
    author="Arm Limited"
    title="Armv7-M Architecture Reference Manual, ARM DDI 0403E.e"
    publisher="Arm"
    year="2021"
    chapter="B3.2.6 AIRCR"
    quotes="PRIGROUP, bits[10:8] ... indicates the binary point position ... resets to 0b000 || Register writes must write 0x05FA to this field, otherwise the write is ignored"
  />
  <ReferenceItem
    id="4"
    author="STMicroelectronics"
    title="PM0056: STM32F10x Cortex-M3 programming manual"
    publisher="ST"
    year="2018"
    chapter="4.4.5 SCB_AIRCR（表 45）"
    quotes="Address offset: 0x0C ... Reset value: 0xFA05 0000 || PRIGROUP 0b011: group [7:4], 16 groups, no subpriority"
  />
  <ReferenceItem
    id="5"
    author="STMicroelectronics"
    title="PM0056: STM32F10x Cortex-M3 programming manual"
    publisher="ST"
    year="2018"
    chapter="4.4.3 SCB_ICSR"
    quotes="Address offset: 0x04 ... Set-pending and clear-pending bits for the PendSV and SysTick exceptions"
  />
  <ReferenceItem
    id="6"
    author="Arm Limited"
    title="Armv7-M Architecture Reference Manual, ARM DDI 0403E.e"
    publisher="Arm"
    year="2021"
    chapter="B3.2.10 到 B3.2.12 SHPR1-3"
    quotes="SHPR1: PRI_4 MemManage, PRI_5 BusFault, PRI_6 UsageFault || SHPR3: PRI_14 PendSV, PRI_15 SysTick"
  />
  <ReferenceItem
    id="7"
    author="STMicroelectronics"
    title="PM0056: STM32F10x Cortex-M3 programming manual"
    publisher="ST"
    year="2018"
    chapter="4.3.11 NVIC register map（表 44）"
    quotes="The base address of the main NVIC register block is 0xE000E100 || NVIC_IPR0 ... 0x300 ... IP[3] IP[2] IP[1] IP[0]"
  />
  <ReferenceItem
    id="8"
    author="STMicroelectronics"
    title="STM32CubeF1, stm32f1xx_hal.c 与 stm32f1xx_hal_cortex.h"
    publisher="ST"
    year="2019"
    chapter="HAL_Init / HAL_InitTick"
    quotes="HAL_NVIC_SetPriorityGrouping(NVIC_PRIORITYGROUP_4); || HAL_InitTick(TICK_INT_PRIORITY); || if (TickPriority < (1UL << __NVIC_PRIO_BITS)) ... || NVIC_PRIORITYGROUP_4 0x00000003U"
  />
  <ReferenceItem
    id="9"
    author="Arm Limited"
    title="Cortex-M3 r1p1 Technical Reference Manual, ARM DDI 0337E"
    publisher="Arm"
    year="2006"
    chapter="5.3.1 Priority levels"
    quotes="priority level from 0 to 255 ... eight-bit PRI_N field || priority level 0 is the highest ... Software prioritization does not affect reset, NMI, and hard fault"
  />
  <ReferenceItem
    id="10"
    author="Arm、ST"
    title="STM32CubeF1 CMSIS 头文件（core_cm3.h 与 stm32f103xb.h）"
    publisher="Arm、ST"
    year="2015"
    chapter="__NVIC_PRIO_BITS / NVIC_EncodePriority"
    quotes="#define __NVIC_PRIO_BITS 4U || (priority << (8U - __NVIC_PRIO_BITS)) || (1UL << __NVIC_PRIO_BITS) - 1UL"
  />
</ReferenceCard>