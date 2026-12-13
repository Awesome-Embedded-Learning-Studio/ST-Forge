---
title: 临界区与 BASEPRI
description: 内核进一小段不许被打断的代码时动了哪个寄存器，为什么不一上来就关掉全部中断，configMAX_SYSCALL_INTERRUPT_PRIORITY 这个阈值由谁定，宏展开成哪几条指令咱们本机编译出来认过。
chapter: 9
order: 4
tags:
  - blue-pill
  - rtos
  - cortex-m3
difficulty: intermediate
---

# 临界区与 BASEPRI

[上一页](./03-context-switch)咱们把切换交给了级别最低的 PendSV，换来的是任何中断都能把它按下去。那这一页咱们要回答的就是反方向的问题了，任务里有一小段要碰共享数据的代码，比如咱们往队列里塞一个指针的时候，咱们不希望它被任何中断打断，那内核替咱们动了哪个寄存器呢？答案是 BASEPRI，一个画阈值线的级别屏蔽寄存器，线以上的中断照常出手，只有线以下的才被拦住。咱们这页把移植层管屏蔽的宏逐条读完，再把它们真的编译出来认一遍。

咱们读的源码还是 FreeRTOS 内核 V11.1.0 的 `portable/GCC/ARM_CM3/`，主角是 `portmacro.h` 里的屏蔽宏和三个内联函数，配角是 `port.c` 里进、出临界区的两个函数。

## 最省事的写法：一关全关

Armv7-M 给了软件一个一键静音的开关，咱们得从它讲起，您才知道移植层放弃了什么。PRIMASK 是一个一位的寄存器，PM0056 给它的描述就一句：它阻止所有级别可配置的异常被激活<RefLink id="2" preview="PM0056 Rev 7, 2.3.4 Exception mask registers 里 Priority mask register 一段" />。咱们把它置成 1 之后，节拍中断、串口中断、全部外设中断都一齐安静了，写起来就是 CMSIS 的 `__disable_irq`。咱们在本机把它编译出来对照看：

```c
static inline void __attribute__((always_inline)) my_disable_irq( void )
{
    __asm volatile ( "cpsid i" ::: "memory" );
}
static inline void __attribute__((always_inline)) my_enable_irq( void )
{
    __asm volatile ( "cpsie i" ::: "memory" );
}
void demo_primask( void )
{
    my_disable_irq();
    my_enable_irq();
}
```

```bash
arm-none-eabi-gcc -mcpu=cortex-m3 -mthumb -c test_primask.c -o test_primask.o
arm-none-eabi-objdump -d test_primask.o
```

```output
   4:	b672      	cpsid	i
   6:	bf00      	nop
   8:	b662      	cpsie	i
```

咱们看到的就是两个字节一条 `cpsid i`（地址 4），关和开都利利落落的，别的行是编译器的栈框。那移植层为什么不用它呢？咱们把代价摆出来您就明白了。咱们一关 PRIMASK，可配置级别的异常就全被拦下了，这里面包括那些跟内核毫无关系、对时间极其敏感的中断。Cortex-M3 技术参考手册在讲处理器特性的时候，专门把低中断延迟列成了卖点，所以多装载与多存储指令都能被中断中途打断，为的就是别让一条长指令拖住级别高的中断<RefLink id="3" preview="Cortex-M3 r1p1 TRM, ARM DDI 0337E, 2.1 处理器特性：Interruptible-continued LDM/STM for low interrupt latency" />。内核要保护的只是几行拷贝指针的代码，可它要用 PRIMASK 来做保护的话，一个级别最高的电机控制中断也得陪着这几行代码干等，咱们觉得这笔延迟付得没有道理。

所以真正的写法是带阈值的屏蔽，只拦够不着的，放行够得着的，咱们要找的开关就是 BASEPRI。

## BASEPRI：画一条阈值线

BASEPRI 住在 Armv7-M 的专用屏蔽寄存器那一组里，是 PRIMASK、FAULTMASK 的邻居。架构手册给它的定义落在两句话上：它改变异常抢占所需的级别门槛，而且只有当它比当前软件的未屏蔽级别数值更小时才起作用，写成零就等于关掉了屏蔽<RefLink id="1" preview="ARM DDI 0403E.e, B1.4.3 The special-purpose mask registers：BASEPRI 条目" />。PM0056 的说法更直白，表里的功能列咱们原样引过来<RefLink id="2" preview="PM0056 Rev 7, 2.3.4, Table 9 BASEPRI register bit assignments" />：

| 位段 | 功能 |
| --- | --- |
| 位 31:8 | 保留 |
| 位 7:4 | BASEPRI[7:4]，级别屏蔽位。写 0x00 无作用，写非零值则定下异常处理的基准级别，处理器不再处理任何级别数值大于等于它的异常 |
| 位 3:0 | 保留 |

两个细节咱们得当场认清楚。咱们头一个要认的是方向，因为级别数值越小而出手越早，[异常级别那一页](../../04-exceptions/01-exception-model/05-priority)讲的就是这套比较规则，所以 16 是比 32 更高的级别。BASEPRI 拦的是“数值大于等于自己”的那批，比自己弱的全部在内，比自己强的照常进来。

咱们第二个要认的是实装宽度，漏了它，配出来的值就没人认。表里写明了位 3:0 保留，所以这颗芯片的级别字段只实装了高四位，PM0056 在外设中断那边给的也是同一句描述，IPR 寄存器给每个中断提供的是 4 位级别字段<RefLink id="2" preview="PM0056 Rev 7, 4.3.7 Interrupt priority registers (NVIC_IPRx)" />。因此您能写进 BASEPRI 的有效值只有 0x00、0x10、0x20 一路到 0xF0 这十六个，往低位写的几个比特处理器根本不看。这批值个个都是 16 的倍数，您拿它除以 16，得的就是档号，后面汇编里出现的 0x50，您就把它读成“阈值设在第 5 档”。

阈值生效的路径，架构手册在执行级别的伪代码里写得清楚，咱们把那一行摘给您：当前执行级别取候选里的最高者，候选里有活跃异常的级别，也有屏蔽寄存器的影响，其中 `if UInt(BASEPRI<7:0>) != 0 then boostedpri = UInt(BASEPRI<7:0>)` 就是 BASEPRI 干的全部活（手册原样带着 `<7:0>`，意思是按寄存器的低八位取值）<RefLink id="1" preview="ARM DDI 0403E.e, B1.5.4 的 Execution priority and priority boosting 小节（B1-527 起）" />。它把软件的执行级别抬到自己的数值上，于是级别数值更大的异常抢不进来，数值更小的照抢不误。NMI 和 HardFault 的级别是固定的 -2 和 -1，压根不走这套比较的路径，所以阈值画在哪它们都不受影响，这也是芯片留给故障处理的后路。

```mermaid
flowchart TB
    subgraph 级别数值轴["异常级别数值轴（数值越小级别越高）"]
        direction TB
        NMI["NMI（-2）与 HardFault（-1）<br/>固定级别，BASEPRI 管不着"]
        HI["数值小于阈值的中断<br/>例如阈值 0x50 时的 0x10、0x20<br/>照常抢占，不进临界区调内核 API"]
        TH["阈值：configMAX_SYSCALL_INTERRUPT_PRIORITY<br/>写进 BASEPRI 的那笔数"]
        LO["数值大于等于阈值的中断<br/>可以调内核 API，临界区期间被拦住"]
    end
    NMI -->|"最高"| HI -->|"抢占被 BASEPRI 拦下的分界"| TH --> LO
```

## 移植层的宏：六个宏，三个动作

咱们现在把 `portmacro.h` 里管屏蔽的宏原样引过来，出自 FreeRTOS 内核 V11.1.0 的 `portable/GCC/ARM_CM3/`，您对着下面的代码听咱们讲：

```c
/* Critical section management. */
extern void vPortEnterCritical( void );
extern void vPortExitCritical( void );
#define portSET_INTERRUPT_MASK_FROM_ISR()         ulPortRaiseBASEPRI()
#define portCLEAR_INTERRUPT_MASK_FROM_ISR( x )    vPortSetBASEPRI( x )
#define portDISABLE_INTERRUPTS()                  vPortRaiseBASEPRI()
#define portENABLE_INTERRUPTS()                   vPortSetBASEPRI( 0 )
#define portENTER_CRITICAL()                      vPortEnterCritical()
#define portEXIT_CRITICAL()                       vPortExitCritical()
```

六个宏背后的动作其实只有三个，咱们一个一个认。写屏蔽值的活归 `vPortRaiseBASEPRI`，文件靠后位置的内联函数就是它：

```c
portFORCE_INLINE static void vPortRaiseBASEPRI( void )
{
    uint32_t ulNewBASEPRI;

    __asm volatile
    (
        "   mov %0, %1                                              \n" \
        "   msr basepri, %0                                         \n" \
        "   isb                                                     \n" \
        "   dsb                                                     \n" \
        : "=r" ( ulNewBASEPRI ) : "i" ( configMAX_SYSCALL_INTERRUPT_PRIORITY ) : "memory"
    );
}
```

`mov` 把配置里的阈值搬进通用寄存器，咱们看着 `msr basepri` 把值写进屏蔽寄存器，随后跟了两条屏障指令。屏障这步咱们得交代一下，移植层在别处注过的话是：屏障平常并非必需，加上是为了把行为完全压进架构规定的行为范围内（原注释见 `portmacro.h` 的 `portYIELD` 宏）。`isb` 在前 `dsb` 在后的顺序，内核里凡写完 BASEPRI 的地方都是它，咱们照原样搬运。

第二个动作是给中断服务程序用的，记的是进入前的旧值。`ulPortRaiseBASEPRI` 开头用 `mrs` 把旧值读了出来，接着写入了新值，最后把旧值还给了调用者。咱们在中断里保护数据，就得用 `portSET_INTERRUPT_MASK_FROM_ISR` 与 `portCLEAR_INTERRUPT_MASK_FROM_ISR` 这对宏了，所以退出时还原的是进入前的那笔旧值。为什么不能退出时直接写零？因为您可能本来就在一个屏蔽生效的上下文里，直接清零会把别人画的阈值也顺手擦了，还原才是对的。

咱们看第三个动作，它是最简单的：`vPortSetBASEPRI` 就是一条 `msr`，`portENABLE_INTERRUPTS()` 给它传了个零，而零正是手册写的“关闭屏蔽”的值，等于把阈值线整个撤掉了。

真正给任务代码用的门面是 `vPortEnterCritical` 与 `vPortExitCritical`，咱们接着读它们在 `port.c` 的第 427 行到 453 行：

```c
void vPortEnterCritical( void )
{
    portDISABLE_INTERRUPTS();
    uxCriticalNesting++;

    /* This is not the interrupt safe version of the enter critical function so
     * assert() if it is being called from an interrupt context.  Only API
     * functions that end in "FromISR" can be used in an interrupt. */
    if( uxCriticalNesting == 1 )
    {
        configASSERT( ( portNVIC_INT_CTRL_REG & portVECTACTIVE_MASK ) == 0 );
    }
}

void vPortExitCritical( void )
{
    configASSERT( uxCriticalNesting );
    uxCriticalNesting--;

    if( uxCriticalNesting == 0 )
    {
        portENABLE_INTERRUPTS();
    }
}
```

这里多了一个叫 `uxCriticalNesting` 的静态计数器，您把它当成进出临界区的签到簿就好理解。临界区套临界区是咱们常碰的事，一个函数自己开了一段，调用链里的函数又开一段，要是退出时无脑写了零，最里层一退就把外层的保护全放了。有了计数器，进一段咱们就给它加一，退一段咱们就减一，减到了零才真正把 BASEPRI 撤掉。这个计数器住在内核的全局变量里，管的是整个调度器的状态，跟单个任务的私产无关。进入函数里还有一条咱们得提醒您的断言：这套不带 FromISR 后缀的入口不许在中断里用，中断里请您走前面那对宏。

## 本机真跑：宏展开成什么指令

咱们光读源码还不够踏实，所以把这几个宏真的编译出来看看。源文件 `test_critical.c` 咱们放在 `.dsh/rewrite/scratch/04-critical-section/` 目录下，同目录里还搁着咱们手写的替身 `FreeRTOSConfig.h`（配置桩，替真工程的配置顶着，咱们放它在这儿是为了让 `portmacro.h` 编译得过），里面咱们取 `configMAX_SYSCALL_INTERRUPT_PRIORITY` 为 0x50。文件里的三个演示函数，咱们让它们各调一对宏，任务版调的是 `portENTER_CRITICAL()` 与 `portEXIT_CRITICAL()` 这一对，中断版调的是 `portSET_INTERRUPT_MASK_FROM_ISR()` 与 `portCLEAR_INTERRUPT_MASK_FROM_ISR()` 这一对，全关版调的则是 `portDISABLE_INTERRUPTS()` 与 `portENABLE_INTERRUPTS()`。下面两条命令是在仓库根目录执行的，您要是进了 scratch 目录再跑，`-I` 后面的路径就得照着改：

```bash
arm-none-eabi-gcc -mcpu=cortex-m3 -mthumb -c .dsh/rewrite/scratch/04-critical-section/test_critical.c \
  -o .dsh/rewrite/scratch/04-critical-section/test_critical.o \
  -I.dsh/rewrite/scratch/04-critical-section \
  -I.refs/freertos-kernel/include \
  -I.refs/freertos-kernel/portable/GCC/ARM_CM3
arm-none-eabi-objdump -d .dsh/rewrite/scratch/04-critical-section/test_critical.o
```

```output
00000000 <demo_task_enter_exit>:
   0:	b580      	push	{r7, lr}
   2:	af00      	add	r7, sp, #0
   4:	f7ff fffe 	bl	0 <vPortEnterCritical>
   8:	f7ff fffe 	bl	0 <vPortExitCritical>
   c:	bf00      	nop
   e:	bd80      	pop	{r7, pc}

00000010 <demo_isr_mask>:
  10:	b480      	push	{r7}
  ...
  16:	f3ef 8211 	mrs	r2, BASEPRI
  1a:	f04f 0350 	mov.w	r3, #80	@ 0x50
  1e:	f383 8811 	msr	BASEPRI, r3
  22:	f3bf 8f6f 	isb	sy
  26:	f3bf 8f4f 	dsb	sy
  ...
  36:	68bb      	ldr	r3, [r7, #8]
  38:	f383 8811 	msr	BASEPRI, r3
  ...

00000048 <demo_all>:
  4e:	f04f 0350 	mov.w	r3, #80	@ 0x50
  52:	f383 8811 	msr	BASEPRI, r3
  56:	f3bf 8f6f 	isb	sy
  5a:	f3bf 8f4f 	dsb	sy
  ...
  62:	2300      	movs	r3, #0
  ...
  68:	f383 8811 	msr	BASEPRI, r3
```

省略号略去的是编译器搬运局部变量和栈上暂存的存取指令。值得认的咱们逐条对上。`mrs r2, BASEPRI` 是 `ulPortRaiseBASEPRI` 开头读旧值的那一步。`mov.w r3, #80` 里的 80 就是 0x50，配置桩里那个阈值经 `mov` 的立即数被搬进了 r3，您看它正好是 16 的倍数，实装宽度那一段在这儿兑现了。`msr BASEPRI, r3` 是真正的写入，后面跟的是 `isb`、`dsb` 两步屏障，跟源码里的顺序一字不差。`demo_all` 尾部地址 0x62 的 `movs r3, #0` 之后，0x68 又执行了一次 `msr`，那就是 `portENABLE_INTERRUPTS()` 写的零。任务版那几行咱们也贴了，您看它的头几行，咱们引的宏在这儿没有展开成指令，编译器给咱们的是一条 `bl`，咱们跟着它跳进了 `vPortEnterCritical` 与 `vPortExitCritical`，跳进去看到的还是前面认过的写屏蔽与撤屏蔽那几步，区别只在进入时读了旧值没有，退出时写的又是旧值还是零。

## 阈值是谁定的：configMAX_SYSCALL_INTERRUPT_PRIORITY

编译时那笔 0x50 是咱们配置桩里随手填的，真正的工程里它来自使用者的 `FreeRTOSConfig.h`。查它的官方解释时咱们空手而归，得如实交代：咱们在内核的 `include/` 头文件注释里找这个名字，咱们 grep 了 V11.1.0 的全部头文件，grep 下来的结果是 `configMAX_SYSCALL_INTERRUPT_PRIORITY` 在 `include/` 下一处都没有出现（命中为零，退出码给的是非零）。内核头文件里压根没它的定义，它是要求使用者自己提供的配置项。能找到的官方注释在官方示例配置 `examples/template_configuration/FreeRTOSConfig.h` 第 313 行起<RefLink id="4" preview="FreeRTOS Kernel V11.1.0, examples/template_configuration/FreeRTOSConfig.h" />，咱们把原文引在下面：

```c
/* configMAX_SYSCALL_INTERRUPT_PRIORITY sets the interrupt priority above which
 * FreeRTOS API calls must not be made.  Interrupts above this priority are never
 * disabled, so never delayed by RTOS activity.  The default value is set to the
 * highest interrupt priority (0).  Not supported by all FreeRTOS ports.
 * See https://www.freertos.org/RTOS-Cortex-M3-M4.html for information specific to
 * ARM Cortex-M devices. */
#define configMAX_SYSCALL_INTERRUPT_PRIORITY     0
```

翻译过来就是：比这个级别更高的中断不许调用 FreeRTOS 的 API，所以它们永远不会被关闭，也就永远不会因为内核的活动被推迟。还有一处咱们得提醒您，示例配置的默认值是 0，而零等于不屏蔽，默认值原样留着的话临界区就形同虚设了，所以真正的工程必须给它一个非零值。

内核对这笔数有一段启动时的自检在把关，不会拿来就直接用的。`port.c` 的 `xPortStartScheduler` 里，咱们把用到的两步摘出来：

```c
*pucFirstUserPriorityRegister = portMAX_8_BIT_VALUE;    /* write all possible bits */
ucMaxPriorityValue = *pucFirstUserPriorityRegister;     /* read back: bits that stuck */
ucMaxSysCallPriority = configMAX_SYSCALL_INTERRUPT_PRIORITY & ucMaxPriorityValue;
configASSERT( ucMaxSysCallPriority );                   /* zero would unmask everything */
configASSERT( ( configMAX_SYSCALL_INTERRUPT_PRIORITY & ( ~ucMaxPriorityValue ) ) == 0U );
```

它把 0xFF 写进一个外设的级别寄存器里，随后把写的值读回来，读回的数就是硬件实装的位，在这颗芯片上读到的是 0xF0。接着咱们看到它检查两件事：您配的阈值按实装位折算后不得为零，因为零就等于把屏蔽关了，而级别为零的中断本来就落在 BASEPRI 的射程之外。阈值里不得含未实装的位，写了处理器也不认。实装位怎么知道，[异常级别那一页](../../04-exceptions/01-exception-model/05-priority)走的是从头文件宏 `__NVIC_PRIO_BITS` 算出来的路，移植层在这儿走的是写满读回的实测路，写什么留下什么，硬件自己交代了。算的路和测的路咱们都走了一遍，算出来的数和测出来的数对上了。

最后一步把关在 `port.c` 第 768 行起的 `vPortValidateInterruptPriority` 里，启用了 `configASSERT` 它才编译进来。带 FromISR 后缀的 API 每次被调用时，它就替咱们读一次 IPSR，认出的就是当前中断号，再去查级别寄存器里的值，级别数值比阈值还小的当场断言失败。咱们这么一看，“高级别中断不许调内核 API”这套纪律落在每次调用时的检查上。示例注释里的“must not be made”您只当提醒读就好，真把违规调用当场拦下来的是咱们前面认过的 `vPortValidateInterruptPriority`。

## 这一页收回了什么

上一页结尾咱们数过处理器备下的家当，数到的是两把栈指针、两个异常，再加一个做屏蔽的寄存器。咱们到这儿把最后那件也认完了，它的用法里藏着一条分工，高级别的中断留给对时间苛刻的活，内核与普通中断共享的世界活在阈值线以下，两边就互不拖累了。这套分工全靠咱们软件这边把 BASEPRI 写对，处理器给咱们的只有寄存器本身。移植层的故事还剩最后一站，[下一页](./05-tick-and-memory-budget)咱们看节拍怎么接、二十 KB 的内存预算怎么分。

::: details 实验记录（待补）
验证层：真正的开发板上（咱们手里的 Blue Pill 跑一个配了 FreeRTOS 的工程，咱们接上调试器）。
要观察什么：咱们在一个任务里进 `portENTER_CRITICAL()` 之后设断点，停住时咱们用调试器读 BASEPRI 寄存器，退出临界区之后咱们再读一次。
预期现象：临界区里咱们应当读到配置文件里 `configMAX_SYSCALL_INTERRUPT_PRIORITY` 左移后的那笔值（例如阈值取 5 档时读到 0x50），退出后咱们读到 0x00，咱们能对上的理由是 PM0056 里“写零无作用”的描述，加上 portmacro.h 里写的 `portENABLE_INTERRUPTS()` 传零，两处说法是吻合的。
手册依据：PM0056 Rev 7 的 Table 9 BASEPRI 位定义，加上 FreeRTOS V11.1.0 portmacro.h 的 `vPortRaiseBASEPRI` 与 `vPortSetBASEPRI`。
记录：待填的模板，咱们还没在开发板上跑过这个工程。
:::

<ReferenceCard>
  <ReferenceItem
    id="1"
    author="Arm Limited"
    title="Armv7-M Architecture Reference Manual, ARM DDI 0403E.e"
    publisher="Arm"
    year="2021"
    chapter="B1.4.3 专用屏蔽寄存器、B1.5.4 的执行级别与优先级提升小节"
    quotes="BASEPRI changes the priority level required for exception preemption. || A value of zero disables masking by BASEPRI."
  />
  <ReferenceItem
    id="2"
    author="STMicroelectronics"
    title="PM0056: STM32F10x Cortex-M3 programming manual"
    publisher="ST"
    year="2018"
    chapter="2.3.4（异常屏蔽寄存器、Table 9 BASEPRI 位定义）、4.3.7（NVIC_IPRx）"
    quotes="When BASEPRI is set to a nonzero value, it prevents the activation of all exceptions with same or lower priority level as the BASEPRI value."
  />
  <ReferenceItem
    id="3"
    author="Arm Limited"
    title="Cortex-M3 r1p1 Technical Reference Manual, ARM DDI 0337E"
    publisher="Arm"
    year="2006"
    chapter="2.1 处理器特性里的低中断延迟条目"
  />
  <ReferenceItem
    id="4"
    author="FreeRTOS"
    title="FreeRTOS Kernel V11.1.0 的 portmacro.h、port.c 与示例 FreeRTOSConfig.h"
    publisher="FreeRTOS"
    year="2024"
    chapter="MIT 许可，见仓库内 LICENSE.md"
    quotes="configMAX_SYSCALL_INTERRUPT_PRIORITY sets the interrupt priority above which FreeRTOS API calls must not be made."
  />
</ReferenceCard>
