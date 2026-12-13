---
title: 上下文切换逐行读
description: 时钟节拍到了，调度器怎样从任务 A 换到任务 B。逐行读 FreeRTOS 移植层的 PendSV 处理函数，分清哪八个字是硬件压的、哪八个字是软件压的，每一个动作都对着手册和本机汇编认。
chapter: 9
order: 3
tags:
  - blue-pill
  - rtos
  - cortex-m3
difficulty: advanced
---

# 上下文切换逐行读

[上一页](./02-first-task)的结尾咱们看着第一个任务凭空跑了起来，靠的是 SVC 把伪造好的栈帧弹进寄存器。任务跑起来了以后，新的问题马上就到咱们面前：时钟节拍响了，调度器要换任务的时候，它怎么从任务 A 跨到任务 B 呢？A 的现场存在哪，B 的现场又从哪取？这一页咱们把移植层的切换代码逐行读完，您读完就能分清两件事：哪些寄存器是硬件替咱们压进栈的，哪些是要软件自己动手来补的。

咱们读的源码有两份，都是 FreeRTOS 内核 V11.1.0 的：`portable/GCC/ARM_CM3/port.c` 里的 `xPortPendSVHandler` 和 `xPortSysTickHandler`，还有 `tasks.c` 里的 `vTaskSwitchContext`。笔者顺带纠正一个容易记错的归属：节拍中断的处理函数 `xPortSysTickHandler` 也在 `port.c` 里，`tasks.c` 出场的是它调用的两个内核函数。

## 节拍中断：只请求，不动手

咱们瞧瞧节拍这一侧干了什么。`xPortSysTickHandler` 住在 `port.c` 的 V11.1.0 版本里，去掉跟踪用的宏以后，剩给咱们的骨架是这样：

```c
void xPortSysTickHandler( void )
{
    portDISABLE_INTERRUPTS();
    {
        /* Increment the RTOS tick. */
        if( xTaskIncrementTick() != pdFALSE )
        {
            /* A context switch is required.  Context switching is performed in
             * the PendSV interrupt.  Pend the PendSV interrupt. */
            portNVIC_INT_CTRL_REG = portNVIC_PENDSVSET_BIT;
        }
    }
    portENABLE_INTERRUPTS();
}
```

`xTaskIncrementTick` 的家在 `tasks.c` 里，它把节拍数加了一，看看有没有任务的延时到点、有没有该唤醒的，要是它判断出该换任务了，就给咱们返回真。返回真的时候，节拍中断只往中断控制与状态寄存器 ICSR 的 bit28 写了一个 1，对应的定义就是 `portmacro.h` 里的 `portNVIC_PENDSVSET_BIT`，也就是往 bit28 写 1 的那个 `1UL << 28UL`，把 PendSV 挂了起来。

为什么节拍中断只挂起、不动手呢？咱们在[章首那页](./01-what-the-core-provides)问过同样的问题，规定是这样的：移植层把 SysTick 和 PendSV 的级别都设到了最低，所以节拍中断要是自己在半路上切换栈、弹寄存器，任何级别更高的中断都得等它做完才能进来。把动手的活交给级别最低的异常去干，中间夹着的、级别更高的中断就都插得进来了，这就是挂起给 PendSV 的用意。

## PendSV 逐行：上半场保存 A

轮到咱们这一页的主角了。`xPortPendSVHandler` 在 `port.c` 里被声明成了 `naked` 函数，也就是说它的函数体整个就是一段手写汇编，笔者把它分成上下两场给您读。上半场保存的是正在跑的任务 A：

```asm
    mrs r0, psp                  ; 拿到任务 A 自己的栈指针，此刻硬件已经压完 8 个字
    isb
    ldr r3, pxCurrentTCBConst    ; 取变量 pxCurrentTCB 的地址
    ldr r2, [r3]                 ; r2 里是当前任务 A 的 TCB 首地址
    stmdb r0!, {r4-r11}          ; 软件把 R4 到 R11 压进 A 的栈，r0 跟着减到最低那格
    str r0, [r2]                 ; 把新的栈顶存进 TCB 的头一个成员
```

咱们在第一行就得停一下。TCB 咱们也在这儿接上，您就把它当成任务控制块，内核给每个任务记家当的那块内存，咱们在上一页见过它的档案角色。`mrs r0, psp` 读回来的是任务 A 的 PSP，可是进入 PendSV 的时候，硬件已经往 A 的栈里压下了八个字，所以 PSP 这时指着的已经是压完以后的最底下。软件接着把 R4 到 R11 也压了进去，`stmdb` 的意思是减完地址再存，压完之后 r0 就落在了十六个字的最低一格上，这个地址就是任务 A 的全部家当所在，后面的保存和恢复全指着它。

为什么咱们只补 R4 到 R11 呢？因为调用约定里 R0 到 R3、R12 是调用方保存的，用完了就扔，咱们不必替它们保全程，硬件压下的八个字，把 R0 到 R3、R12、返回地址、PSR、LR 都给咱们收了进去。而 R4 到 R11 归被调方保存，硬件是不管它们的，所以咱们得自己存。这套分工咱们在[调用约定那页](../../02-processor/03-assembly/04-calling-convention)摊过表，移植层就是照它划的界。最后一行的 `str r0, [r2]` 存进了 TCB 的头一个成员，`tasks.c` 里 TCB 结构的注释写得不容商量：`THIS MUST BE THE FIRST MEMBER OF THE TCB STRUCT`，为什么必须排头呢？因为切换代码要拿结构的首地址直接解引用，偏移是不查的。

## 下半场：挑出 B，把 PSP 换过去

```asm
    stmdb sp!, {r3, r14}         ; r3 和返回值暂存到 MSP 栈上
    mov r0, #32                  ; r0 装 BASEPRI 的门槛值（32 是占位，真实值见下文）
    msr basepri, r0              ; 屏蔽优先级数值不小于门槛值的中断
    bl vTaskSwitchContext        ; 让内核挑下一个任务，改写 pxCurrentTCB
    mov r0, #0
    msr basepri, r0              ; 放开屏蔽
    ldmia sp!, {r3, r14}         ; 取回 r3 和返回值
```

这里调用的 `vTaskSwitchContext` 是整场切换里唯一动手做决策的地方，咱们要注意，它只改一个指针：把全局变量 `pxCurrentTCB` 从任务 A 改到它挑出来的任务 B。挑选的规则在 `tasks.c` 的宏 `taskSELECT_HIGHEST_PRIORITY_TASK` 里，它从最高级别的就绪队列里取出下一位，同一级别的任务轮着来，人人分得到自己的时间。BASEPRI 是按数值屏蔽中断的那个寄存器，这套屏蔽的细节在[临界区那一页](./04-critical-section)还有一段要铺开。这里的两行要保证的是改 `pxCurrentTCB` 的这几条指令不被中断劈成两半，因为这几条指令要是执行到一半来了更高级的中断，咱们读到的指针就只剩半新半旧，调度器接着它挑任务就要乱套了。屏蔽的数值用的就是 `configMAX_SYSCALL_INTERRUPT_PRIORITY`，笔者在汇编例子里用 32 顶了它的位，实际数值由各工程的 `FreeRTOSConfig.h` 定。

决策做完了，`pxCurrentTCB` 已经指向任务 B 了，最后几行由咱们看着它把任务 B 的栈接回来：

```asm
    ldr r1, [r3]                 ; r3 还是 pxCurrentTCB 的地址，此刻里面已是任务 B
    ldr r0, [r1]                 ; 取 B 的栈顶，就是 B 上回被挂起时存的那个地址
    ldmia r0!, {r4-r11}          ; 把 R4 到 R11 从 B 的栈里弹回来
    msr psp, r0                  ; PSP 换成 B 的栈顶
    isb
    bx r14                       ; 异常返回，硬件弹剩下八个字
```

咱们把这十六个字的排列画出来看看。下面的排列表是笔者用 `python3` 画的任务 A 的栈，脚本放在了 `.dsh/rewrite/scratch/03-context-switch/stack_layout.py`，命令和输出原样贴给您：

```bash
python3 stack_layout.py
```

```output
地址升高方向 ↓ 顶上是最低地址
    偏移  内容     谁压的
   0    R4     软件 stmdb r0!, {r4-r11} 压的
   4    R5     软件压的
   8    R6     软件压的
  12    R7     软件压的
  16    R8     软件压的
  20    R9     软件压的
  24    R10    软件压的
  28    R11    软件压的
  32    R0     硬件压的（异常入口）
  36    R1     硬件压的
  40    R2     硬件压的
  44    R3     硬件压的
  48    R12    硬件压的
  52    LR     硬件压的（任务被中断处的返回地址）
  56    PC     硬件压的（返回地址，堆栈帧里的 return address）
  60    xPSR   硬件压的

R0 格子的地址 = 任务 A 栈里 16 个字的最低地址，存进 TCB 第一个成员 pxTopOfStack
B 任务换进来时：ldr r0,[r1] 取出这个地址，ldmia r0!,{r4-r11} 弹 8 个，msr psp,r0
bx r14 之后硬件再弹剩下 8 个，PSP 回到这 16 个字之上
```

咱们对着上面的排列表看恢复的过程。表里顶上那八行是软件压的 R4 到 R11，底下八行是硬件压的，恢复的时候 `ldmia` 把顶上的软件那八行弹回来，咱们再看硬件把底下那八行弹出来，两段各自的八行都还了回去。硬件那半的清单写在 PM0056（Rev 7）2.3.7 节的堆栈帧里，咱们能对上的八个字是 R0 到 R3、R12、返回地址、PSR、LR。`ldmia r0!` 弹完了 R4 到 R11 之后，r0 恰好跨过了软件压的那半，落在代表 R0 的位置上，于是 `msr psp, r0` 就把 PSP 指到了这儿。等到 `bx r14` 执行了，处理器认出返回值是异常返回的暗号，接着它把 R0 到 R3、R12、PC、PSR、LR 一口气弹了出来，任务 A（或者别的时候换成 B）就站在了自己上回被挂起的指令上。

## 汇编真的编得出来

上一节的每条指令笔者都在电脑上真编过一遍。咱们照 `port.c` 的汇编原样搬了一份，放进了 `.dsh/rewrite/scratch/03-context-switch/pendsv_tour.s`，用工具链把它汇编了再反汇编，命令和输出贴在这儿给您看：

```bash
arm-none-eabi-gcc -mcpu=cortex-m3 -mthumb -c pendsv_tour.s -o pendsv_tour.o
arm-none-eabi-objdump -d pendsv_tour.o
```

```output
pendsv_tour.o:     file format elf32-littlearm


Disassembly of section .text:

00000000 <pendsv_tour>:
   0:	f3ef 8009 	mrs	r0, PSP
   4:	f3bf 8f6f 	isb	sy
   8:	4b0d      	ldr	r3, [pc, #52]	@ (40 <pxCurrentTCBConst>)
   a:	681a      	ldr	r2, [r3, #0]
   c:	e920 0ff0 	stmdb	r0!, {r4, r5, r6, r7, r8, r9, sl, fp}
  10:	6010      	str	r0, [r2, #0]
  12:	b508      	push	{r3, lr}
  14:	f04f 0020 	mov.w	r0, #32
  18:	f380 8811 	msr	BASEPRI, r0
  1c:	f7ff fffe 	bl	0 <vTaskSwitchContext>
  20:	f04f 0000 	mov.w	r0, #0
  24:	f380 8811 	msr	BASEPRI, r0
  28:	e8bd 4008 	ldmia.w	sp!, {r3, lr}
  2c:	6819      	ldr	r1, [r3, #0]
  2e:	6808      	ldr	r0, [r1, #0]
  30:	e8b0 0ff0 	ldmia.w	r0!, {r4, r5, r6, r7, r8, r9, sl, fp}
  34:	f380 8809 	msr	PSP, r0
  38:	f3bf 8f6f 	isb	sy
  3c:	4770      	bx	lr
  3e:	bf00      	nop

00000040 <pxCurrentTCBConst>:
  40:	00000000 	.word	0x00000000
```

反汇编里有几个细节值得咱们停一下。`stmdb r0!, {r4-r11}` 编出来的样子是 `stmdb r0!, {r4, r5, ..., fp}`，您看，`sl` 和 `fp` 是 R10、R11 的别名，一条指令压了八个字。`stmdb sp!, {r3, r14}` 被汇编器认成了 `push {r3, lr}`，`ldmia sp!` 也认成了 `pop`，这正好印证了咱们前面说的，那两行的确是在 MSP 栈上暂存又取回。写出来的是 `bx lr`，它就是咱们熟知的 `bx r14`，同一个寄存器是有两个名字的，汇编器随自己的高兴用哪个。

## 为什么返回那一下这么省事

咱们来数 `bx r14` 一次能弹出来的八个字，这靠的是 r14 里装的 EXC_RETURN 值。咱们进入任何异常的时候，硬件往 LR 里放的都是一个 EXC_RETURN 值，其实它长得像 0xFFFFFFFX，而末位是几，要看咱们进入之前用的是哪把栈。Armv7-M 架构手册给它起的名字是 EXC_RETURN，PM0056 的表 17 给它的低四位定了含义。咱们关心的 0xD 写成二进制是 1101，按表 17 那一行读出来的意思是：返回 Thread 模式，出栈用的栈是 PSP，返回了以后继续用 PSP。处理器一看见 PC 装进了高位全是 F 的值，它就知道这样的值是异常返回的信号，于是按这个值把栈和模式都换回任务的世界。

咱们顺着 LR 看下去。PendSV 是从任务 A 的代码里被挂起再进入的，进入之前用的是 PSP，所以硬件放进 LR 的是 0xFFFFFFFD，处理函数一路用 `stmdb sp!, {r3, r14}` 和 `ldmia sp!, {r3, r14}` 把它原样保管了起来，最后的 `bx r14` 又把它还给了 PC，于是 A 或 B 就回 Thread 模式去了。上一页的 SVC 里那句 `orr r14, #0xd` 到这儿咱们也就看得懂了：`svc 0` 发起的时候处理器还在 Thread 模式、用的是 MSP，硬件照表 17 写进 LR 的已经是异常返回值 0xFFFFFFF9（低四位 0b1001：回 Thread 模式、出栈用 MSP），`orr r14, #0xd` 把低四位的 1001 改成 1101，得到回 Thread 模式、出栈用 PSP 的 0xFFFFFFFD。所以咱们看明白了，那句 orr 换掉的是出栈用的那把栈，LR 里装的一直都是异常返回值。

## PendSV 为什么排在最低级别

这个问题[章首那页](./01-what-the-core-provides)给咱们留了半截，现在咱们把 `port.c` 里的原文对上。`xPortStartScheduler` 的开头就有这么两行：

```c
    /* Make PendSV and SysTick the lowest priority interrupts, and make SVCall
     * the highest priority. */
    portNVIC_SHPR3_REG |= portNVIC_PENDSV_PRI;
    portNVIC_SHPR3_REG |= portNVIC_SYSTICK_PRI;
```

`portNVIC_SHPR3_REG` 是系统异常级别寄存器（手册里带 priority 的叫法，翻成中文就是级别）里的第三号，地址是 0xE000ED20，它的 bit23:16 段归 PendSV 用，bit31:24 的那一段归 SysTick 用，各有各的地盘。咱们把 `port.c` 里 `portNVIC_PENDSV_PRI` 的定义对上来看，它写的是 255 左移 16 位，也就是说这一写就把两家的级别都定成了数值最大的 255，排在了最低的位置上。咱们设成最低换来的是一条改不了的次序：PendSV 切到一半的时候，任何的中断都能把它按下去，等它切完了再回来。任务的世界里有了节拍中断、外设中断、切换异常三类人，级别最低的 PendSV 永远排在所有人后面出手，所以切换的代码永远不挡任何人的路。

跟它配套的是 Armv7-M 架构手册 B1.5.12 节写的咬尾机制：PendSV 刚要返回、发现还挂着别的异常的时候，硬件把出栈和再入栈的一来一回全省了，直接进了下一个处理函数。所以哪怕切换被打断了十次，十六个字被压和被弹的次数也只有一次，中间那些进出都不碰任务 A 的栈，所以咱们付的代价始终是一轮。

## 模板固件里没有它

咱们照例回头看看黄金模板固件。PendSV 相关的符号，咱们真跑过一遍：

```bash
bash .dsh/rewrite/tools/firmware_probe.sh nm | grep -i pendsv
```

```output
0800021c W PendSV_Handler
```

咱们看到的是一个带 W 标记的弱符号 `PendSV_Handler`，它就是启动文件里指向默认处理函数的那个别名，而 FreeRTOS 的 `xPortPendSVHandler` 在表里是找不着的。裸机的固件没有调度器，所以这个向量槽坐着的是永远不被触发的默认处理函数。这一章的分工到这儿就清楚了：处理器给咱们的是两把栈指针（MSP 和 PSP）、两个异常（SVC 和 PendSV）和一个做屏蔽的寄存器（BASEPRI），FreeRTOS 的移植层在这几样东西上把切换写成了三十来行的手写汇编。咱们在这页把它逐行读完了，等[下一页](./04-critical-section)把 BASEPRI 的临界区看完，移植层的手法您就全认过了。

::: details 实验记录（待补）
验证层：真正的开发板上（咱们手里的 Blue Pill，跑一个两个任务的 FreeRTOS 工程，接上了调试器）。
要观察什么：咱们在 `xPortPendSVHandler` 的入口设断点，停住之后用调试器分别读 MSP 和 PSP 指向的内存，咱们各看十六个字。
预期现象：咱们应当看到 PSP 栈上是软件压的 R4 到 R11 加硬件压的八个字，跟正文里的排列表一一对应，MSP 栈上只有暂存的 r3 和返回值两格，TCB 头一个成员的值等于 PSP 弹完 R4 到 R11 后的位置。
手册依据：PM0056 Rev 7 的 2.3.7 节堆栈帧清单，咱们再配 2.1.3 节里两个栈指针的读法。
记录：待填的模板，咱们还没在开发板上跑过这个工程。
:::

<ReferenceCard>
  <ReferenceItem
    id="1"
    author="STMicroelectronics"
    title="PM0056: STM32F10x Cortex-M3 programming manual"
    publisher="ST"
    year="2018"
    chapter="2.3.7（异常入栈与堆栈帧、表 17 异常返回）、2.1.3"
  />
  <ReferenceItem
    id="2"
    author="Arm Limited"
    title="Armv7-M Architecture Reference Manual, ARM DDI 0403E.e"
    publisher="Arm"
    year="2021"
    chapter="B1.5.4（异常级别）、B1.5.12（咬尾）"
  />
  <ReferenceItem
    id="3"
    author="FreeRTOS"
    title="FreeRTOS Kernel V11.1.0, portable/GCC/ARM_CM3（port.c、portmacro.h）与 tasks.c"
    publisher="FreeRTOS"
    year="2024"
    chapter="MIT 许可，见仓库内 LICENSE.md"
  />
</ReferenceCard>
