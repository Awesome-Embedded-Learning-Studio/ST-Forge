---
title: volatile：少一个词，轮询就变成死循环
description: 编译器开了优化之后为什么敢把轮询删成死循环，volatile 凭一个词把读访问救回来，汇编对照加本机线程演示，两份真跑的输出。
chapter: 0
order: 4
tags:
  - blue-pill
  - c-language
difficulty: intermediate
---

# volatile：少一个词，轮询就变成死循环

上一页咱们把一排寄存器装进了 `GPIO_TypeDef` 这个名字里，咱们当时只把开头那个 volatile 说成给编译器下的禁令，它凭什么管用，咱们没讲。这一页咱们就把这笔钱还上。写寄存器咱们练过了，另一件咱们天天干的事是等寄存器变，volatile 管的就是这件事。咱们等串口把一帧发完，等 Flash 的操作做完，咱们再等转换器把数据备好。最朴素的等法是轮询，咱们反复读一个变量，读到它变了为止。

等的东西是真实存在的。RM0008（ST 给 STM32F10xxx 编的参考手册）里，串口的状态寄存器 USART_SR 有一位 TC，咱们翻到手册就知道它说的是发送完成，咱们在原文里读到 This bit is set by hardware，翻译过来就是帧发完了之后由硬件把 TC 置成 1。一帧发没发完是外设自己说了算，咱们的程序只有读它的份，轮询就是咱们跟这类状态位打交道的第一种方式<RefLink id="1" preview="RM0008 Rev 21, 27.6.1 节 USART_SR 的 TC 位" />。

## 一个最小的轮询

咱们把等的事缩到最小，写这么一个程序：

```c
#include <stdint.h>

uint32_t flag = 0;

int main(void)
{
    while (flag == 0) {
    }
    return 0;
}
```

flag 的初值是 0，循环体是空的。按咱们的本意，这个 while 要一遍一遍地读 flag，直到外面的谁把它改成 1。麻烦的是，编译器也读了这个程序，而且读得跟咱们不一样。在 C 的世界里，一个普通变量的值只能被程序自己的语句改变，而这个循环体里没有一条语句写 flag，编译器于是有充分的理由认定它永远是 0：读一次就够了，剩下的圈全是原地空转。

咱们不能光凭嘴说，笔者把同一个 poll.c 源码用两种优化档位编给 Cortex-M3 看。-O0 原封不动地翻译，-O2 是咱们平时开的常规优化。机器码咱们读不动，所以每条命令后面咱们都跟一条 objdump，让它把目标文件还原成汇编给咱们看，`-d` 选项干的就是这件事：

```console
$ arm-none-eabi-gcc -mcpu=cortex-m3 -mthumb -O0 -c poll.c -o poll_O0.o
$ arm-none-eabi-objdump -d poll_O0.o
...
00000000 <main>:
   0:	b480      	push	{r7}
   2:	af00      	add	r7, sp, #0
   4:	bf00      	nop
   6:	4b04      	ldr	r3, [pc, #16]	@ (18 <main+0x18>)
   8:	681b      	ldr	r3, [r3, #0]
   a:	2b00      	cmp	r3, #0
   c:	d0fb      	beq.n	6 <main+0x6>
   e:	2300      	movs	r3, #0
  10:	4618      	mov	r0, r3
  12:	46bd      	mov	sp, r7
  14:	bc80      	pop	{r7}
  16:	4770      	bx	lr
  18:	00000000 	.word	0x00000000
```

咱们不用会写汇编，咱们只看跳转。地址 c 的 beq.n 是相等则跳，flag 为 0 时它跳回地址 6，而 6 正是重新取 flag 地址、重新读 flag 值的地方。每一圈都真的重读了一遍内存，咱们期望的行为完整保留。没开优化的时候，编译器偷不了懒。

## -O2 把读删掉了

咱们再看 -O2，咱们在这里遇上死循环了：

```console
$ arm-none-eabi-gcc -mcpu=cortex-m3 -mthumb -O2 -c poll.c -o poll_O2.o
$ arm-none-eabi-objdump -d poll_O2.o
...
00000000 <main>:
   0:	4b02      	ldr	r3, [pc, #8]	@ (c <main+0xc>)
   2:	681b      	ldr	r3, [r3, #0]
   4:	b10b      	cbz	r3, a <main+0xa>
   6:	2000      	movs	r0, #0
   8:	4770      	bx	lr
   a:	e7fe      	b.n	a <main+0xa>
   c:	00000000 	.word	0x00000000
```

咱们从地址 0 和 2 看起，咱们看到它们把 flag 读进 r3，这是整个程序里唯一的一次读。地址 4 的 cbz 是为零则跳，咱们看到 r3 里是 0，它就跳到地址 a。地址 a 的 b.n 是无条件跳，跳的目标恰好是它自己的地址。接下来发生的事就一成不变了，CPU 干的只剩反复跳到自己，咱们再数不出一条碰内存的指令。硬件哪怕在这一毫秒就把 flag 改成了 1，可咱们写的这段程序永远不会知道这件事，咱们就这样亲眼看到了死循环的样子。

```mermaid
flowchart LR
    A["读一次 flag"] --> B{"值是 0？"}
    B -->|"是"| C["跳到自己，原地转圈"]
    C --> B
    B -->|"不是"| D["返回"]
```

末尾那行 .word 咱们顺带认一下，它是给取地址指令存常数的字面量池，还没链接所以是 0，链接之后才会填上 flag 的真地址，不影响咱们今天读的循环结构。

咱们手里是同一份代码，-O0 编出来的能用，-O2 编出来的卡死。咱们怪不着编译器，要怪就怪咱们没把话说全。C 的规则本来就假设没有别人的手，可硬件编程里偏偏全是别人的手：

| 谁的手在改它 | 咱们的场景 |
| --- | --- |
| 硬件 | 内存映射的寄存器，状态位被外设自己改 |
| 中断服务函数 | 跟主循环共享的标志变量，另一条执行流在写 |
| 另一个线程 | 板子上咱们基本碰不到，电脑上演示用 |

咱们在表里列的三种手改的都是程序外的内存，编译器删读的毛病却哪种都会犯。咱们想拦住这个毛病，所以手里需要一个词。

## volatile 把读要回来

专门干这件事的词就是 volatile。咱们把声明那行换成 `volatile uint32_t flag = 0;`，其余的咱们一字不改（存成 pollv.c），再用同样的 -O2 编：

```console
$ arm-none-eabi-gcc -mcpu=cortex-m3 -mthumb -O2 -c pollv.c -o pollv_O2.o
$ arm-none-eabi-objdump -d pollv_O2.o
...
00000000 <main>:
   0:	4a02      	ldr	r2, [pc, #8]	@ (c <main+0xc>)
   2:	6813      	ldr	r3, [r2, #0]
   4:	2b00      	cmp	r3, #0
   6:	d0fc      	beq.n	2 <main+0x2>
   8:	2000      	movs	r0, #0
   a:	4770      	bx	lr
   c:	00000000 	.word	0x00000000
```

咱们对着 volatile 版看，载入指令 ldr 这回住进了循环里，beq.n 跳回的地址是 2，正是重新读 flag 的 ldr 指令。每一圈都真的在读，外面的改动下一圈就能看见。volatile 的全部作用就是这个，它不替咱们加速，也不替咱们加锁，只下一条禁令：对这个变量的每次访问都要原样发生，不许删、不许合并、不许挪走其中的任何一样。

电脑上咱们还能把死循环当场跑起来看。笔者写了一个用线程扮演硬件的程序：笔者让它睡上一秒，笔者再让它把 ready 置成 1，咱们的主循环就等它。worker.c 的源码在下面，workerv.c 跟它的差别只有 volatile 一个词：

```c
#include <pthread.h>
#include <stdint.h>
#include <stdio.h>
#include <unistd.h>

static uint32_t ready = 0;

static void *hardware_role(void *arg)
{
    (void)arg;
    sleep(1);
    ready = 1u;
    return NULL;
}

int main(void)
{
    pthread_t tid;
    pthread_create(&tid, NULL, hardware_role, NULL);
    while (ready == 0u) {
    }
    puts("ready is 1 now, loop exits");
    pthread_join(tid, NULL);
    return 0;
}
```

咱们在本机 gcc 上真跑，两边都套上两秒的 timeout（本机是 x86-64 的 gcc，现象跟 ARM 侧的道理是一样的）：

```console
$ gcc -Wall -Wextra -O2 worker.c -o worker -pthread
$ timeout 2 ./worker
$ echo $?
124
$ gcc -Wall -Wextra -O2 workerv.c -o workerv -pthread
$ timeout 2 ./workerv
ready is 1 now, loop exits
$ echo $?
0
```

没有 volatile 的版本两秒后还在原地跳，到点就被 timeout 强杀了，退出码 124 说的就是这回事。加了 volatile 的版本一秒钟就看见 ready 变 1，正常退出了。线程这个场景咱们严格讲该用原子量，就是 C11 里专门保证读和写一次做完、编译器不许拆的那类类型，咱们这里只是借它把原理演出来，板子上真正的别人的手，指的是硬件和中断。

## 它住在哪里，管到哪里

现在咱们回头看上一页 `typedef volatile struct` 开头那个 volatile，它的意思就是：这一排成员住在外设地址上，访问别给咱们省。ST 的头文件也是同一个心思，工程里用到的 core_cm3.h（CMSIS 给 Cortex-M3 内核准备的头文件）把 `__IO` 定义成了 volatile，GPIO_TypeDef 的七个成员用的正是这个记号<RefLink id="2" preview="core_cm3.h, L170：#define __IO volatile" />。内存映射寄存器、中断与主程序共享的标志，是咱们这门课里 volatile 的两大主场。

咱们也别把 volatile 当万灵药。它保证的只是每次访问都发生，它当不了锁。位操作那一页咱们看过三步走的读改写，咱们知道那三步是三次独立的访问，也知道 volatile 只能保证每次的访问都发生，也拦不住中断把咱们的读改写劈成两半，那类麻烦咱们得另想办法，到异常与中断那一章咱们会正面遇到。

::: details 实验记录（待补）
验证层：真板（咱们手里的开发板，用调试器读寄存器的读数就行）。
要观察什么：咱们把一个带 volatile 的轮询程序跑起来，让它反复读串口状态寄存器 USART_SR 的 TC 位，咱们用调试器同时看这块内存。
预期现象：咱们应当看到 TC 位在发送完成之后被硬件改成 1，咱们的轮询跟着退出循环，咱们的理由是手册写 TC 由硬件置位。
手册依据：RM0008 Rev 21 的 27.6.1 节，原文里咱们读到 This bit is set by hardware，翻译过来就是发送完成了之后由硬件把 TC 置成 1。
记录：待填的模板，咱们还没在开发板上验证过。
:::

轮询是等的一种，另一种是把等的活交给硬件，让它在事情发生的瞬间打断咱们的程序。打断靠的是向量表，那是芯片里一张地址固定、登记着每个中断该跳去哪个函数的表，表里装的是一个个函数的入口地址。这类地址在 C 里长什么样，就是下一页的主角，咱们在[函数指针](./05-function-pointers)里把它的语法拿下。

<ReferenceCard>
  <ReferenceItem
    id="1"
    author="STMicroelectronics"
    title="RM0008: STM32F101xx, STM32F102xx, STM32F103xx, STM32F105xx and STM32F107xx reference manual"
    publisher="ST"
    year="2021"
    chapter="27.6.1 USART_SR"
    quotes="Bit 6 TC: Transmission complete. This bit is set by hardware if the transmission of a frame containing data is complete and if TXE is set."
  />
  <ReferenceItem
    id="2"
    author="Arm Limited"
    title="core_cm3.h — CMSIS core header for Cortex-M3"
    publisher="Arm"
    year="2016"
    chapter="L170"
    quotes="#define __IO volatile  /*!< Defines 'read / write' permissions */"
  />
</ReferenceCard>
