---
title: 节拍、时间片与 20 KB 的栈预算
description: 节拍从 SysTick 来，时间片靠节拍分，任务栈和内核堆要从 20 KB 的 SRAM 里抠。咱们算算这块板子装得下几个任务。
chapter: 9
order: 5
tags:
  - blue-pill
  - rtos
  - cortex-m3
difficulty: intermediate
---

# 节拍、时间片与 20 KB 的栈预算

上一页咱们把 BASEPRI 的临界区读完了，这一章的机制也就凑齐了。不过还有两个问题笔者一直没敢绕过去：调度器判断“该换任务了”所依赖的节拍，它从哪来的，一秒又响了几下。还有个更实际的问题在等着咱们，每个任务都有独立的一块栈，而 Blue Pill 只有 20 KB 的 SRAM，咱们得看看这块板子装得下几个任务。这一页咱们把这两件事办完，顺手也给整章收了尾。

这一页读的源码还是 FreeRTOS Kernel V11.1.0，用的是 `port.c`、`task.h`、`heap_4.c` 和官方配置模板 `FreeRTOSConfig.h`。前四页的机制不挑板子，这一页可不一样了，咱们要算内存，数字都得对着咱们手里的这块 STM32F103C8T6 来。

## 节拍从 SysTick 来

咱们都知道调度器自己没有表，它的时间感全靠一个周期性的中断喂出来，这个中断就是咱们要认识的节拍（tick）。咱们关心的节拍密度，由配置文件里的 `configTICK_RATE_HZ` 定，官方配置模板在它旁边留了一句注释，笔者把它原样搬给您：

```c
/* examples/template_configuration/FreeRTOSConfig.h, FreeRTOS Kernel V11.1.0 */
/* configTICK_RATE_HZ sets frequency of the tick interrupt in Hz, normally
 * calculated from the configCPU_CLOCK_HZ value. */
#define configTICK_RATE_HZ                         100
```

也就是说 `configTICK_RATE_HZ` 写了 100 的话，节拍一秒就响了 100 下，每一下是 10 毫秒的间隔。ARM_CM3 移植层喂表用的是 Cortex-M3 内置的 SysTick 定时器（它的计数原理您在[异常与中断站讲 SysTick 的那一章](../../04-exceptions/02-systick/)见过），配置它的函数在 `port.c` 里，咱们搬关键的几句：

```c
/* portable/GCC/ARM_CM3/port.c, FreeRTOS Kernel V11.1.0, vPortSetupTimerInterrupt() */
/* Configure SysTick to interrupt at the requested rate. */
portNVIC_SYSTICK_LOAD_REG = ( configSYSTICK_CLOCK_HZ / configTICK_RATE_HZ ) - 1UL;
portNVIC_SYSTICK_CTRL_REG = ( portNVIC_SYSTICK_CLK_BIT_CONFIG | portNVIC_SYSTICK_INT_BIT | portNVIC_SYSTICK_ENABLE_BIT );
```

重装值是怎么算出来的，`configSYSTICK_CLOCK_HZ` 又是个什么东西，`port.c` 的开头给咱们留了交代：

```c
/* portable/GCC/ARM_CM3/port.c, FreeRTOS Kernel V11.1.0, 第 95 到 96 行 */
#ifndef configSYSTICK_CLOCK_HZ
    #define configSYSTICK_CLOCK_HZ             ( configCPU_CLOCK_HZ )
#endif
```

要是您没有单独定义它，SysTick 就照着主频走了。咱们拿 [时钟那一章](../../05-boot-and-clock/)配置出来的 72 MHz 算给您看：主频 72 MHz、节拍 1000 Hz 的话，重装值就是 72000000 除以 1000 再减 1 的结果，咱们算得 71999。SysTick 计到 0 的时候，节拍中断就进来了，正好是 10 毫秒一下的节奏。这个除法也顺手给您提了个醒：算出来的重装值要塞进 SysTick 的 24 位计数器，`port.c` 里写明了上限：

```c
/* portable/GCC/ARM_CM3/port.c, FreeRTOS Kernel V11.1.0, 第 81 行 */
#define portMAX_24_BIT_NUMBER                 ( 0xffffffUL )
```

24 位所能数到的上限是 16777215。要是您把节拍放到 1 Hz，72 MHz 下重装值就得是 71999999 了，那就塞不进去了。好在配置模板给咱们留了两条路：给 SysTick 单独定义 `configSYSTICK_CLOCK_HZ`，让它跑在低一些的时钟上，或者您把节拍调密就行了。

节拍中断进来以后干了什么，[上下文切换那一页](./03-context-switch)咱们已经逐行读过了：它只把节拍数加一，看看有没有该唤醒的，要换的话就挂起 PendSV。这一页咱们往下补一件事：调度器拿每一次节拍，除了延时唤醒，还拿它干了什么。

## 时间片：同等级任务轮流坐庄

咱们看 `tasks.c` 里节拍递增的那个函数，它旁边有一段注释把这个用途挑明了（这段外面还包着一层 SMP 的条件编译，咱们手里的 ARM_CM3 移植是单核，所以咱们只取它的单核路径，那个判断后面还跟着一个覆盖率测试的空操作分支，咱们就用省略号把它略去）：

```c
/* tasks.c, FreeRTOS Kernel V11.1.0, xTaskIncrementTick() 内 */
/* Tasks of equal priority to the currently running task will share
 * processing time (time slice) if preemption is on, and the application
 * writer has not explicitly turned time slicing off. */
#if ( ( configUSE_PREEMPTION == 1 ) && ( configUSE_TIME_SLICING == 1 ) )
{
    #if ( configNUMBER_OF_CORES == 1 )
    {
        if( listCURRENT_LIST_LENGTH( &( pxReadyTasksLists[ pxCurrentTCB->uxPriority ] ) ) > 1U )
        {
            xSwitchRequired = pdTRUE;
        }
        /* ... */
    }
    #endif
}
#endif
```

咱们把它翻译过来：抢占开着的前提下，同一个任务等级里要是排了不止一个就绪任务，那每来一次节拍的时候，正在跑的任务就让出处理器，换成同等级的下一位，这就是咱们说的时间片（time slice）。您设两个同为等级 1 的任务，其实谁也不比谁急，节拍每响一下咱们就给它们换一次班，谁也不会被饿着的。换班的动作就是[上下文切换那一页](./03-context-switch)读的那套 PendSV 切换，调度器只是拿节拍当了闹钟。

不过这个轮流是默认行为，而它也留了退路：配置模板给时间片留了开关，笔者把注释给您搬来：

```c
/* examples/template_configuration/FreeRTOSConfig.h, FreeRTOS Kernel V11.1.0 */
/* Set configUSE_TIME_SLICING to 1 to have the scheduler switch between Ready
 * state tasks of equal priority on every tick interrupt.  Set
 * configUSE_TIME_SLICING to 0 to prevent the scheduler switching between Ready
 * state tasks just because there was a tick interrupt.  ... */
#define configUSE_TIME_SLICING                     0
```

您写 0 的话，时间片就关掉了，同等级的两个任务里早到的那个会一直跑，跑到它自己阻塞了才轮到下一个。怎么选您说了算：任务之间讲究公平分时的，时间片就给您留着。任务分了主次、低的只是帮衬的，关掉它反而省掉一堆无谓的切换。

节拍的事就到这，接下来咱们算内存。

## 每个任务要多少栈

每个任务都有独立的一块栈，[第一个任务那一页](./02-first-task)的伪造栈帧就摆在这块栈上。您想知道栈有多大，就得由 `xTaskCreate` 的第三个参数说了算，它的注释写得非常清楚，笔者给您搬过来：

```c
/* include/task.h, FreeRTOS Kernel V11.1.0, xTaskCreate() 的参数说明 */
 * @param uxStackDepth The size of the task stack specified as the number of
 * variables the stack can hold - not the number of bytes.  For example, if
 * the stack is 16 bits wide and uxStackDepth is defined as 100, 200 bytes
 * will be allocated for stack storage.
```

参数给的是字的个数，字节的换算在它后头。一个字多大的问题，移植层的类型定义给了咱们答案：

```c
/* portable/GCC/ARM_CM3/portmacro.h, FreeRTOS Kernel V11.1.0, 第 55 到 58 行 */
#define portSTACK_TYPE    uint32_t
...
typedef portSTACK_TYPE   StackType_t;
```

在咱们的 Cortex-M3 上，`StackType_t` 是 32 位的 `uint32_t`，所以一个字就是 4 个字节。您写栈深 256，内核就给您分 1024 字节。这话笔者不想只停在纸面上，本机把它编出来看了一眼。编译用的命令和工具链版本是：

```bash
cd .dsh/rewrite/scratch/05-tick-and-memory-budget
K=/home/charliechen/ST-forge/.refs/freertos-kernel
arm-none-eabi-gcc -mcpu=cortex-m3 -mthumb -c -I. -I$K/include \
  -I$K/portable/GCC/ARM_CM3 -o tasks.o $K/tasks.c
```

编译干净地退出了（exit=0，工具链是 Arch 的 arm-none-eabi-gcc 16.2.0），算栈字节数的逻辑落在 `prvCreateTask` 里，反汇编贴给您：

```output
00000000 <prvCreateTask>:
       0:	b580      	push	{r7, lr}
       2:	b08a      	sub	sp, #40	@ 0x28
       4:	af04      	add	r7, sp, #16
       6:	60f8      	str	r0, [r7, #12]
       8:	60b9      	str	r1, [r7, #8]
       a:	607a      	str	r2, [r7, #4]
       c:	603b      	str	r3, [r7, #0]
       e:	687b      	ldr	r3, [r7, #4]
      10:	009b      	lsls	r3, r3, #2
      12:	4618      	mov	r0, r3
      14:	f7ff fffe 	bl	0 <pvPortMalloc>
      18:	6138      	str	r0, [r7, #16]
      1a:	693b      	ldr	r3, [r7, #16]
      1c:	2b00      	cmp	r3, #0
      1e:	d013      	beq.n	48 <prvCreateTask+0x48>
      20:	2054      	movs	r0, #84	@ 0x54
      22:	f7ff fffe 	bl	0 <pvPortMalloc>
```

两条都值得您停一下。偏移 0x10 处的 `lsls r3, r3, #2` 干的是左移两位，也就是乘了 4，栈深乘上 4 才是字节数的换算，这跟注释说的“一个字”对上了，算完的结果随后交给 `pvPortMalloc` 去分。偏移 0x20 处的 `movs r0, #84` 则告诉咱们，每个任务除了栈还有一份任务控制块（TCB，内核给每个任务记的档案），它的尺寸在笔者编出的最小配置里量出来是 84 字节。这个 84 可是跟着配置走的，开了软件定时器、通知数组开得大，这个数就涨了。后头的估算里，TCB 的开销笔者按 84 算，您改了配置就重新量一遍。

还有一个不请自来的消费者，它就是咱们的空闲任务。调度器一跑起来它就上岗了，没让您创建，却一样要栈和 TCB 的开销，栈深用的就是 `configMINIMAL_STACK_SIZE`：

```c
/* examples/template_configuration/FreeRTOSConfig.h, FreeRTOS Kernel V11.1.0 */
/* configMINIMAL_STACK_SIZE defines the size of the stack used by the Idle task
 * (in words, not in bytes!).  The kernel does not use this constant for any other
 * purpose.  ... */
#define configMINIMAL_STACK_SIZE                   128
```

128 个字的栈深，换算过来是 512 字节的栈，再算上一份 84 字节的 TCB。这笔开销在您创建第一个任务之前就花出去了，预算里得给它留好了位置的。

## 20 KB 的 SRAM 够放几个任务

现在咱们把三笔数目摆在一起。SRAM 的总量，数据手册的第一页就写了它：原文是“20 Kbytes of SRAM”，出处是 ST 的 STM32F103x8/xB 数据手册（DS5319）第 1 节的特性清单，完整文档名咱们放在文末的参考卡里了。SRAM 从哪个地址开始，RM0008（ST 给 STM32F103 系列的参考手册）的 3.3.1 节给了咱们 `0x2000 0000`，跟 [内存那一章](../../03-memory/)的布局也接得上。咱们的链接脚本认的同样是这个数：

```ld
/* project/0_template/firmware/STM32F103C8TX_FLASH.ld */
  RAM   (xrw) : ORIGIN = 0x20000000, LENGTH = 20K
```

总量咱们算过了，是 20480 字节的 SRAM。那已经花掉多少了呢？咱们对黄金模板固件跑一次 `size`：

```bash
.dsh/rewrite/tools/firmware_probe.sh size
```

```output
   text	   data	    bss	    dec	    hex	filename
   3012	     12	      4	   3028	    bd4	/home/charliechen/ST-forge/.dsh/rewrite/firmware/build/STM32F1.elf
```

咱们跑完 size 就看到了，SRAM 里住的是 `data` 加 `bss`，模板固件的 12 加 4 一共才 16 字节，留给咱们的几乎是整块白板，剩下的都是您的预算，不过里面还要划一块给内核堆。

任务的栈和 TCB，刚才咱们看到的都是 `pvPortMalloc` 分出来的，背后是内核自带的一块数组。动态分配的实现住在 `portable/MemMang/` 下面，三个文件的差别在收不收内存：`heap_1.c` 分出去就不管了，`heap_2.c` 肯把内存收回来还给咱们，`heap_4.c` 在这个基础上还会顺手合并相邻的空块，所以多数应用选的是它，咱们也按 heap_4 算。开头的定义您一看就明白：

```c
/* portable/MemMang/heap_4.c, FreeRTOS Kernel V11.1.0, 第 95 行 */
    PRIVILEGED_DATA static uint8_t ucHeap[ configTOTAL_HEAP_SIZE ];
```

数组有多大的问题，答案还是配置文件给的，笔者搬给您：

```c
/* examples/template_configuration/FreeRTOSConfig.h, FreeRTOS Kernel V11.1.0 */
/* Sets the total size of the FreeRTOS heap, in bytes, when heap_1.c, heap_2.c
 * or heap_4.c are included in the build.  ... Note the heap will appear in the .bss
 * section.  ... */
#define configTOTAL_HEAP_SIZE                        4096
```

模板默认给了 4096 字节，注释里那句 `.bss` 也顺手回答了咱们一个问题：这块堆是从 SRAM 里划出来的，不占 Flash 的地盘。

数目都齐了，咱们写个小程序来算。它把任务数、每个任务的栈深（字）和堆大小当输入，把各部分的占用和剩余都报出来。咱们把它放在 `.dsh/rewrite/scratch/05-tick-and-memory-budget/budget.py`，全文贴给您：

```python
#!/usr/bin/env python3
"""输入任务数、每任务栈深（字）和堆大小，输出 SRAM 的占用与剩余。"""

SRAM_TOTAL = 20 * 1024   # 数据手册：20 Kbytes of SRAM
USED_BY_STATIC = 12 + 4  # 模板固件 size：data + bss
WORD = 4                 # StackType_t = uint32_t
TCB_BYTES = 84           # 最小配置下 sizeof(TCB_t)

def budget(task_count, stack_words, heap_bytes):
    stack_bytes = task_count * stack_words * WORD
    tcb_bytes = task_count * TCB_BYTES
    used = USED_BY_STATIC + heap_bytes
    heap_free = heap_bytes - stack_bytes - tcb_bytes
    remaining = SRAM_TOTAL - used
    return stack_bytes, tcb_bytes, heap_free, remaining

for n, words, heap in [(4, 256, 8192), (8, 128, 6144), (12, 96, 6144), (16, 64, 4096)]:
    s, t, f, r = budget(n, words, heap)
    print(f"任务 {n:2d} 个，栈 {words} 字（{words*WORD} B）/个，堆 {heap} B："
          f"栈共 {s} B，TCB 共 {t} B，堆内剩 {f} B，SRAM 剩 {r} B"
          + ("  <-- 堆不够了" if f < 0 else ""))
```

咱们跑一下 `python3 budget.py`，看到的输出是：

```output
任务  4 个，栈 256 字（1024 B）/个，堆 8192 B：栈共 4096 B，TCB 共 336 B，堆内剩 3760 B，SRAM 剩 12272 B
任务  8 个，栈 128 字（512 B）/个，堆 6144 B：栈共 4096 B，TCB 共 672 B，堆内剩 1376 B，SRAM 剩 14320 B
任务 12 个，栈 96 字（384 B）/个，堆 6144 B：栈共 4608 B，TCB 共 1008 B，堆内剩 528 B，SRAM 剩 14320 B
任务 16 个，栈 64 字（256 B）/个，堆 4096 B：栈共 4096 B，TCB 共 1344 B，堆内剩 -1344 B，SRAM 剩 16368 B  <-- 堆不够了
```

您看得出来，真正限制任务数的是 `configTOTAL_HEAP_SIZE`，因为栈和 TCB 住的其实是堆，您要是把堆用到见底，`pvPortMalloc` 就分不出内存来了，您建任务时 `xTaskCreate` 就只能拿到一个失败。最后一行 16 个任务在 4 KB 的堆里装不下，堆剩了负数，可 SRAM 还空着 16 KB 的余量，这就是堆开小了的后果。您反过来看前几行，堆里剩的够再塞几个任务，SRAM 里剩的也放得下主栈和中断嵌套。所以笔者的答案是：这块 20 KB 的板子，装十来个栈深一百字上下的任务轻轻松松，堆开到 8 KB、每个任务给 256 字的栈，也只花掉 SRAM 的一半。您要操心的是堆别见底，SRAM 见底的事还远着呢。

有两笔开销是咱们的小程序没算到的：空闲任务那 512 字节的栈加 84 字节的 TCB，是从堆里出的，所以 `configTOTAL_HEAP_SIZE` 的份额里得留出它。队列、信号量、软件定时器也都是这个堆的住户，任务之间的通信越多，堆也就越紧了。要是您想把每个字节在编译期就确定下来，还有静态分配的路：`configSUPPORT_STATIC_ALLOCATION` 开到 1 之后用 `xTaskCreateStatic`，栈和 TCB 由您自己拿静态数组备好，堆就完全不掺和了。

::: details 实验记录（待补）
验证层：真板（咱们手里的 Blue Pill，跑的是带 RTOS 的固件，咱们拿调试器读内存）。
要观察什么：咱们在板上跑两个任务，在各自的循环里调 `uxTaskGetStackHighWaterMark(NULL)`，返回值存进的是全局变量，咱们用调试器读它。
预期现象：返回值应当是一个字的数目，乘 4 就是任务至今栈的最低剩余量，比创建时给的栈深小不少，差的部分就是用掉的高水位。
手册依据：`include/task.h` 里 `uxTaskGetStackHighWaterMark` 的注释，写着返回值是创建以来剩余栈空间的最小值，单位是字的数目。
记录：待填的模板，咱们还没在真正的开发板上验证过。
:::

## 全章自检

处理器给了 RTOS 什么，这一章四页机制加这一页的数目，咱们一起走完了。到了收尾的时候，您拿下面几问考考自己，答不上来就回去翻对应的那页：

1. MSP 和 PSP 各在什么时候用？谁把 PSP 交给第一个任务？（[章首](./index)与[第一个任务那页](./02-first-task)）
2. SVC 进场和 PendSV 换班，各压弹哪些寄存器，哪些归硬件、哪些归软件？（[上下文切换那页](./03-context-switch)）
3. 临界区为什么靠 BASEPRI 关？关掉之后哪一级中断还进得来？（[上一页](./04-critical-section)）
4. 72 MHz、1000 Hz 的组合，节拍重装值您算得出多少？塞不进 24 位计数器时改哪个配置？（本页）
5. `xTaskCreate` 的栈深参数单位是什么？限制任务数的是 SRAM 还是内核堆？（本页）

要是这五问您都能顺手答出来，那就可以去[结业任务](../../10-capstone/01-acceptance-task)了。板上跑一个真的 RTOS 工程，这门课没有安排：结业任务给您的是自选一个控制需求、在板上留下实测记录的验收要求和记录模板，这一章的东西要在开发板上真跑起来，靠的是各页留的实验槽位，您自己去填。您学完想继续往哪走，[去向那页](../../10-capstone/02-where-to-go-next)给您备了几条路。

<ReferenceCard>
  <ReferenceItem
    id="1"
    author="STMicroelectronics"
    title="STM32F103x8/xB datasheet (DS5319 Rev 20)"
    publisher="ST"
    year="2025"
    chapter="第 1 节 特性清单"
    quotes="20 Kbytes of SRAM"
  />
  <ReferenceItem
    id="2"
    author="STMicroelectronics"
    title="RM0008: STM32F101xx, STM32F102xx, STM32F103xx, STM32F105xx and STM32F107xx reference manual"
    publisher="ST"
    year="2021"
    chapter="3.3.1 Embedded SRAM"
    quotes="The SRAM start address is 0x2000 0000"
  />
  <ReferenceItem
    id="3"
    author="FreeRTOS"
    title="FreeRTOS Kernel V11.1.0, portable/GCC/ARM_CM3/port.c 与 portable/MemMang/heap_4.c"
    publisher="FreeRTOS"
    year="2024"
    chapter="vPortSetupTimerInterrupt、configSYSTICK_CLOCK_HZ 缺省、ucHeap；MIT 许可，见仓库内 LICENSE.md"
    quotes="( configSYSTICK_CLOCK_HZ / configTICK_RATE_HZ ) - 1UL || ucHeap[ configTOTAL_HEAP_SIZE ]"
  />
  <ReferenceItem
    id="4"
    author="FreeRTOS"
    title="FreeRTOS Kernel V11.1.0, include/task.h 与 examples/template_configuration/FreeRTOSConfig.h"
    publisher="FreeRTOS"
    year="2024"
    chapter="uxStackDepth 参数说明、高水位注释、配置模板各宏的注释"
    quotes="The size of the task stack specified as the number of variables the stack can hold - not the number of bytes"
  />
</ReferenceCard>
