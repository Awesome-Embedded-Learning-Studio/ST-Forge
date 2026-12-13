---
title: 第一个任务怎样启动
description: 逐行读 FreeRTOS 的 ARM_CM3 移植层，看第一个任务的栈帧怎样被代码摆好，又怎样借 SVC 异常进任务。
chapter: 9
order: 2
tags:
  - blue-pill
  - rtos
  - cortex-m3
difficulty: intermediate
---

# 第一个任务怎样启动

上一页咱们把处理器给 RTOS 备下的家底数过了（[上一页](./01-what-the-core-provides)里有清单）：两把栈指针咱们认过了，SVC 咱们这一页要用它进场，PendSV 咱们留到下一页讲切换的时候再碰，BASEPRI 咱们留给后面讲临界区的页面。这一页咱们跟着移植层的代码，看看调度器启动的那一刻，一次中断都没挨过的第一个任务，栈上凭什么已经摆好了一份“中断现场”。

这一页读的源码是 FreeRTOS Kernel V11.1.0 的 `portable/GCC/ARM_CM3/port.c` 和 `tasks.c`。进场路上挑大梁的是下面四个函数，笔者把它们的分工列给您，后面不再解释了。配角 `vTaskStartScheduler` 和 `xPortStartScheduler` 出场的时候，咱们再当场看它们的代码：

| 函数 | 在哪 | 干什么 |
| --- | --- | --- |
| `pxPortInitialiseStack` | `port.c` | 任务创建时，往任务栈上摆一份伪造的中断栈帧 |
| `prvAddNewTaskToReadyList` | `tasks.c` | 把新任务挂上就绪表，顺手定下 `pxCurrentTCB` |
| `prvPortStartFirstTask` | `port.c` | 执行 `svc 0`，触发进场 |
| `vPortSVCHandler` | `port.c` | 从任务栈里恢复寄存器，靠异常返回进任务 |

## 问题在哪

任务函数您写过，它长得就像一个普通的 C 函数。不过“函数返回”这件事对任务是荒唐的，因为它底下并没有可以返回的地方。更要紧的还在进场那头：`vPortSVCHandler` 结尾的 `bx r14` 走的是异常返回，而异常返回的语义是“把栈顶的硬件栈帧弹回寄存器”。

一次中断都没有经历过的任务，它的帧只能由代码摆好，而摆在哪、摆什么、什么时候摆，就是咱们这一页要回答的内容了。

## 创建任务时，栈帧就摆好了

咱们顺着 `xTaskCreate` 往下走，最终会调到 `port.c` 里的 `pxPortInitialiseStack`，函数是原样搬来的，注释也是 FreeRTOS 自己写的：

```c
/* portable/GCC/ARM_CM3/port.c, FreeRTOS Kernel V11.1.0, pxPortInitialiseStack() */
StackType_t * pxPortInitialiseStack( StackType_t * pxTopOfStack,
                                     TaskFunction_t pxCode,
                                     void * pvParameters )
{
    /* Simulate the stack frame as it would be created by a context switch
     * interrupt. */
    pxTopOfStack--;                             /* Offset added to account for the way the MCU uses the stack on entry/exit of interrupts. */
    *pxTopOfStack = portINITIAL_XPSR;           /* xPSR */
    pxTopOfStack--;
    *pxTopOfStack = ( ( StackType_t ) pxCode ) & portSTART_ADDRESS_MASK; /* PC */
    pxTopOfStack--;
    *pxTopOfStack = ( StackType_t ) portTASK_RETURN_ADDRESS; /* LR */
    pxTopOfStack -= 5;                          /* R12, R3, R2 and R1. */
    *pxTopOfStack = ( StackType_t ) pvParameters; /* R0 */
    pxTopOfStack -= 8;                          /* R11, R10, R9, R8, R7, R6, R5 and R4. */

    return pxTopOfStack;
}
```

Cortex-M3 的栈是满递减栈（Armv7-M 架构手册 B1.5.6 节：压栈时硬件减了栈指针才写数），所以代码里的每句 `pxTopOfStack--` 都是往下挪一个字再写。摆完之后任务栈从低地址往高地址长成下面的样子，咱们一格一格对过：

| 距栈顶的偏移 | 内容 | 值 |
| --- | --- | --- |
| +0 到 +7 | R4 到 R11 | 全 0 |
| +8 | R0 | 任务参数 `pvParameters` |
| +9 到 +12 | R1、R2、R3、R12 | 全 0 |
| +13 | LR | `prvTaskExitError` 的地址 |
| +14 | PC | 任务函数地址，最低位清零 |
| +15 | xPSR | `0x01000000` |

帧里一共摆了十六个字，您核对一下上一页讲过的硬件栈帧：异常进出时硬件推弹八个字，xPSR、返回地址、LR、R12、R3、R2、R1、R0。这里的伪造帧把要弹的八个字摆在了同样的位置上，外面再垫八个字给软件保存的 R4 到 R11。

有三个值值得您停下来看一看。xPSR 写的是 `0x01000000`，它的来源是宏 `portINITIAL_XPSR`，而 bit 24 是 EPSR（执行程序状态寄存器，xPSR 里装 T 位的那一段）里的 T 位。T 位为 0 的时候，处理器会认定当前的指令流不在 Thumb 状态，取指的时候就报 INVSTATE 用法错误，Arm 的原文咱们放在文末的参考卡里了。所以 T 位得提前置成 1。PC 写的是任务函数地址清掉最低位之后的值，`portSTART_ADDRESS_MASK` 的注释说明了缘由，该地址要经异常返回装进 PC。LR 写的是 `prvTaskExitError`，任务函数要是真的执行了返回，就会落进那个转不出去的死循环，调试的时候一眼就能看到。

`tasks.c` 那边的调用位置也给您。`prvInitialiseNewTask` 里的这句，把返回值存进了任务控制块：

```c
/* tasks.c, FreeRTOS Kernel V11.1.0, prvInitialiseNewTask() */
pxNewTCB->pxTopOfStack = pxPortInitialiseStack( pxTopOfStack, pxTaskCode, pvParameters );
```

任务控制块的第一个成员就是 `pxTopOfStack`（TCB 是内核给每个任务记的档案），结构体定义的旁边，FreeRTOS 写了一行大写注释，意思是栈顶指针必须当 TCB 的第一个成员，原文咱们原样放在文末的参考卡里了。恢复现场的代码到时候只做一次 `ldr r0, [r1]`，它假定控制块的开头就是栈顶指针。您要留意，这样的约定靠成员位置兑现，移植层和内核两头都按这个位置写死了。

## 第一个跑谁，创建时就定了

`vPortSVCHandler` 进场的时候并不挑任务，它认的只有 `pxCurrentTCB` 这个全局变量。那调度器还没跑的时候，是谁给它赋的值？答案在 `tasks.c` 的 `prvAddNewTaskToReadyList` 里，咱们把关键的几句搬给您：

```c
/* tasks.c, FreeRTOS Kernel V11.1.0, prvAddNewTaskToReadyList() */
if( pxCurrentTCB == NULL )
{
    /* There are no other tasks, or all the other tasks are in
     * the suspended state - make this the current task. */
    pxCurrentTCB = pxNewTCB;
    /* ... */
}
else
{
    /* If the scheduler is not already running, make this task the
     * current task if it is the highest priority task to be created
     * so far. */
    if( xSchedulerRunning == pdFALSE )
    {
        if( pxCurrentTCB->uxPriority <= pxNewTCB->uxPriority )
        {
            pxCurrentTCB = pxNewTCB;
        }
        /* ... */
    }
    /* ... */
}
```

第一个创建的任务直接当上了“当前任务”，之后每创建了一个新任务，只要它的任务等级（源码里的 `uxPriority`，数值大的是等级高的，空闲任务的等级就是 0）不低于现任，就把它换成新的当前任务。所以您在 `main` 里创建完任务再调 `vTaskStartScheduler`，`pxCurrentTCB` 就已经指向等级最高的那个就绪任务了。真正的逐任务轮转要等调度器跑起来，而轮转的驱动来自节拍中断，那是下一页上下文切换的事。

## 启动调度器，最后一步是执行 svc

`vTaskStartScheduler` 创建好了空闲任务，然后关中断（`vTaskStartScheduler` 里调用 `portDISABLE_INTERRUPTS()` 那行的注释说了：创建好的任务栈里，伪造帧存的中断状态是开的，等第一个任务进场的时候会自动放开），接着调用的是 `xPortStartScheduler`。移植层这边做了三件事，而进场是三件事之后的最后一步，咱们照着源码看：

```c
/* portable/GCC/ARM_CM3/port.c, FreeRTOS Kernel V11.1.0, xPortStartScheduler() */
/* Make PendSV and SysTick the lowest priority interrupts, and make SVCall
 * the highest priority. */
portNVIC_SHPR3_REG |= portNVIC_PENDSV_PRI;
portNVIC_SHPR3_REG |= portNVIC_SYSTICK_PRI;
portNVIC_SHPR2_REG = 0;

/* Start the timer that generates the tick ISR.  Interrupts are disabled
 * here already. */
vPortSetupTimerInterrupt();

/* Initialise the critical nesting count ready for the first task. */
uxCriticalNesting = 0;

/* Start the first task. */
prvPortStartFirstTask();
```

PendSV 和 SysTick 被拨到了最低的中断等级，SVC 则被拨到最高的等级，SysTick 配好了节拍，然后就轮到 `prvPortStartFirstTask` 上场了。它是带 `naked` 属性的函数，函数体是彻底的汇编，`svc 0` 之前的那段咱们逐行看：

```asm
ldr r0, =0xE000ED08   ; r0 = VTOR 寄存器的地址（向量表偏移寄存器）
ldr r0, [r0]          ; r0 = VTOR 的值，也就是向量表的地址
ldr r0, [r0]          ; r0 = 向量表第一项，主栈指针的复位值
msr msp, r0           ; 把主栈指针拨回这个复位值
cpsie i               ; 放开中断
cpsie f               ; 放开 fault
dsb                   ; 数据同步屏障，等前面的访存都完成
isb                   ; 指令同步屏障，等流水线清干净
svc 0                 ; 触发 SVCall 异常，进场
nop                   ; svc 之后这条不该被执行
```

连着的两次 `ldr r0, [r0]` 是这段里最绕的地方，咱们慢一点读。VTOR 在地址 `0xE000ED08`（Armv7-M 手册的寄存器表），它的值是向量表自己的地址，而向量表的第一项存的是主栈指针的复位值，PM0056 的 2.3.4 节也说了同样的意思，原文咱们原样放在文末的参考卡里了。为什么不写个栈顶常量，偏要从向量表现取？因为启动文件和链接脚本怎么布局，都会左右主栈顶的位置，而向量表里现成存着的值是复位硬件算好的，取它是最稳的。这也解释了那句 `msr msp`：从 `main` 走到这，启动代码和内核已经把主栈用掉了一截，把指针拨回了起点，等于给调度器腾出了整块主栈。

您看，`svc 0` 执行的那一刻，硬件就按向量表里第 11 号异常（编号 SVCall 写在 Armv7-M 手册的枚举里）跳进了 `vPortSVCHandler`，同时把返回地址等八个字压进主栈，LR 里也装上了异常返回值。

## vPortSVCHandler：恢复现场，然后借异常返回退场

这个函数也是 `naked` 的，函数体是彻底的汇编，咱们原样搬：

```asm
/* portable/GCC/ARM_CM3/port.c, FreeRTOS Kernel V11.1.0, vPortSVCHandler() */
ldr r3, pxCurrentTCBConst2      ; r3 = &pxCurrentTCB
ldr r1, [r3]                    ; r1 = pxCurrentTCB，当前任务的控制块
ldr r0, [r1]                    ; r0 = 控制块第一项，任务栈顶指针
ldmia r0!, {r4-r11}             ; 从任务栈连弹八个字进 R4-R11，r0 事后指到 R0 格
msr psp, r0                     ; 把任务栈顶写进进程栈指针 PSP
isb                             ; 屏障，等 PSP 写入生效
mov r0, #0
msr basepri, r0                 ; BASEPRI 清零，不屏蔽任何中断
orr r14, #0xd                   ; LR 低四位或上 0xD，改成 0xFFFFFFFD
bx r14                          ; 异常返回，硬件接手

.align 4
pxCurrentTCBConst2: .word pxCurrentTCB
```

前三行把任务栈顶拿到了手。`ldmia` 是 load multiple 的缩写，是连读多个字的指令，而指针每读一个就加一格，它一口气把 R4 到 R11 弹回了寄存器，弹完之后 `r0` 正好停在伪造帧的 R0 格上，您留意这个落点。`msr psp, r0` 把这个位置交给了 PSP。到了这一步处理器还待在处理模式，栈用的还是主栈，不过任务自己的栈已经就位了。

`orr r14, #0xd` 是整段汇编里唯一改动了异常返回语义的一条指令，咱们把它算给您看。异常进入的时候，硬件往 LR 里装了一个异常返回值，此刻它的值是 `0xFFFFFFF9`。低四位在 Armv7-M 手册的表 B1-8 里有明确的含义：`0xFFFFFFF9` 表示退回线程模式、用主栈，而 `0xFFFFFFFD` 表示退回线程模式、用进程栈。SVC 是从线程模式、用主栈的代码里触发的，所以硬件填的是前者。`0xFFFFFFF9` 或上 `0xD` 得到的正是 `0xFFFFFFFD`，于是 `bx r14` 执行的时候，处理器认出这是个异常返回值（手册规定写到 PC 的值以 `0xF` 开头时就按异常返回处理），按新的语义退场：切回线程模式，改用的是 PSP。硬件再把 PSP 指着的八个字弹回寄存器，xPSR 回了状态寄存器，PC 落进了任务函数的入口，其余六个也各回各位了。

弹完的那一瞬间，PC 里是任务函数的地址，xPSR 的 T 位是 1，R0 里装的是任务参数，处理器就站在了任务函数的第一条指令上。您回头看 `pxPortInitialiseStack` 摆的十六个字：R4 到 R11 由 `ldmia` 弹走，R0 到 xPSR 由异常返回的硬件弹走，而每个格子都派上了用场。两个函数隔了几百行代码，配的却是一对。

光看 C 里嵌的汇编写法还不够放心，笔者把移植层的源码原样编了一遍再反汇编，逐条核对了。本机用的是 Arm GNU 工具链，编译命令和版本贴给您：

```bash
mkdir -p .dsh/rewrite/scratch/02-first-task && cd .dsh/rewrite/scratch/02-first-task
arm-none-eabi-gcc -mcpu=cortex-m3 -mthumb -c -I. \
  -I/home/charliechen/ST-forge/.refs/freertos-kernel/include \
  -I/home/charliechen/ST-forge/.refs/freertos-kernel/portable/GCC/ARM_CM3 \
  -o port.o /home/charliechen/ST-forge/.refs/freertos-kernel/portable/GCC/ARM_CM3/port.c
arm-none-eabi-gcc --version | head -1
```

编译无告警地退出了，咱们看到的版本输出是：

```output
arm-none-eabi-gcc (Arch Repository) 16.2.0
```

`vPortSVCHandler` 的反汇编如下（命令是 `arm-none-eabi-objdump -d port.o | sed -n '/<vPortSVCHandler>/,/^$/p'`，咱们逐条对过）：

```output
000000b0 <vPortSVCHandler>:
  b0:	4b07      	ldr	r3, [pc, #28]	@ (d0 <pxCurrentTCBConst2>)
  b2:	6819      	ldr	r1, [r3, #0]
  b4:	6808      	ldr	r0, [r1, #0]
  b6:	e8b0 0ff0 	ldmia.w	r0!, {r4, r5, r6, r7, r8, r9, sl, fp}
  ba:	f380 8809 	msr	PSP, r0
  be:	f3bf 8f6f 	isb	sy
  c2:	f04f 0000 	mov.w	r0, #0
  c6:	f380 8811 	msr	BASEPRI, r0
  ca:	f04e 0e0d 	orr.w	lr, lr, #13
  ce:	4770      	bx	lr
```

`prvPortStartFirstTask` 也是从同一个目标文件里来的，笔者只把命令里匹配的名字换掉了：

```output
000000d6 <prvPortStartFirstTask>:
  d6:	4806      	ldr	r0, [pc, #24]	@ (f0 <prvPortStartFirstTask+0x1a>)
  d8:	6800      	ldr	r0, [r0, #0]
  da:	6800      	ldr	r0, [r0, #0]
  dc:	f380 8808 	msr	MSP, r0
  e0:	b662      	cpsie	i
  e2:	b661      	cpsie	f
  e4:	f3bf 8f4f 	dsb	sy
  e8:	f3bf 8f6f 	isb	sy
  ec:	df00      	svc	0
  ee:	bf00      	nop
  f0:	e000ed08 	.word	0xe000ed08
  f4:	bf00      	nop
```

反汇编和源码是逐条对得上的，笔者一条一条数过，每条都对上了。末尾字面量池里的 `0xe000ed08` 也值得您留意，那正是 VTOR 的地址，编译器把源码里的 `=0xE000ED08` 放进了池子，变成供第一条 `ldr` 取用的字面量。

::: details 实验记录（待补）
验证层：真板（咱们手里的 Blue Pill，用调试器读寄存器的读数就行）。
要观察什么：`vPortSVCHandler` 执行完 `msr psp` 之后，咱们读一遍 SP 寄存器和 PC 寄存器，再单步跨过 `bx r14` 的时候，咱们再读一次。
预期现象：单步之前 SP 读到的应该是主栈地址、PC 停在 `bx r14` 上，单步之后 SP 跳到任务栈的伪造帧处、PC 落进任务函数第一条指令，理由是 `0xFFFFFFFD` 指定了退回线程模式并改用进程栈。
手册依据：Armv7-M 架构手册的表 B1-8，写明了 `0xFFFFFFFD` 对应线程模式加进程栈。
记录：待填的模板，咱们还没在真正的开发板上验证过。
:::

## 全程串起来

咱们把这一趟画成一条线，您对着上面的函数名走一遍：

```mermaid
flowchart TD
    A["xTaskCreate<br>（tasks.c）"] --> B["pxPortInitialiseStack<br>在任务栈上摆 16 个字"]
    B --> C["prvAddNewTaskToReadyList<br>把等级最高的任务设为 pxCurrentTCB"]
    C --> D["vTaskStartScheduler<br>创建空闲任务，关中断"]
    D --> E["xPortStartScheduler<br>配 PendSV、SysTick 等级，起节拍"]
    E --> F["prvPortStartFirstTask<br>重置 MSP，执行 svc 0"]
    F --> G["vPortSVCHandler<br>弹 R4-R11，PSP 指向伪造帧，LR 改 0xFFFFFFFD"]
    G --> H["bx r14 异常返回<br>硬件弹 8 个字，切线程模式用 PSP"]
    H --> I["任务函数第一条指令"]
```

您看，这趟路里硬件只出了两次手，都落在了最后：一次是 `svc 0` 引发的异常进入（压八个字进主栈、填 LR），一次是 `bx r14` 的异常返回（从 PSP 弹八个字、切模式）。摆栈、取栈顶、弹 R4 到 R11 的这些活，全是移植层的代码铺好的。上一页咱们读到过，异常是任务代码进内核的合法入口，这一页咱们把这话落到了栈帧上：RTOS 只要保证栈上有一份合法的帧，就能借硬件的异常通道把自己送进任何一个任务。之后节拍中断来了想换任务，走的还是同一套机制，只是压栈换成真的保存（[下一页](./03-context-switch)咱们逐行读它）。

<ReferenceCard>
  <ReferenceItem
    id="1"
    author="Arm Limited"
    title="Armv7-M Architecture Reference Manual, ARM DDI 0403E.e"
    publisher="Arm"
    year="2021"
    chapter="B1.5.6 Exception entry behavior"
    quotes="the hardware saves eight 32-bit words, comprising xPSR, ReturnAddress, LR (R14), R12, R3, R2, R1, and R0 || Attempting to execute an instruction while EPSR.T == 0 results in an INVSTATE UsageFault"
  />
  <ReferenceItem
    id="2"
    author="Arm Limited"
    title="Armv7-M Architecture Reference Manual, ARM DDI 0403E.e"
    publisher="Arm"
    year="2021"
    chapter="Table B1-8 EXC_RETURN definition of exception return behavior"
    quotes="0xFFFFFFF9: Return to Thread mode, return stack Main || 0xFFFFFFFD: Return to Thread mode, return stack Process"
  />
  <ReferenceItem
    id="3"
    author="Arm Limited"
    title="Armv7-M Architecture Reference Manual, ARM DDI 0403E.e"
    publisher="Arm"
    year="2021"
    chapter="B1.5.6 / B3.2.5"
    quotes="constant integer SVCall = 11 || 0xE000ED08 VTOR, Vector Table Offset Register"
  />
  <ReferenceItem
    id="4"
    author="STMicroelectronics"
    title="PM0056: STM32F10x Cortex-M3 programming manual"
    publisher="ST"
    year="2018"
    chapter="2.3.4 Vector table"
    quotes="The vector table contains the reset value of the stack pointer, and the start addresses, also called exception vectors, of the exception handlers in the vector table"
  />
  <ReferenceItem
    id="5"
    author="Real-Time Engineers Ltd."
    title="FreeRTOS Kernel V11.1.0 源码（.refs/freertos-kernel，port.c 与 tasks.c）"
    chapter="pxPortInitialiseStack、prvPortStartFirstTask、vPortSVCHandler 等四个函数"
    quotes="Simulate the stack frame as it would be created by a context switch interrupt || THIS MUST BE THE FIRST MEMBER OF THE TCB STRUCT"
  />
</ReferenceCard>
