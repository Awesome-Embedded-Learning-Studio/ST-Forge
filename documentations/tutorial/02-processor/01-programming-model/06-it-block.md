---
title: IT 块：if 不跳转也能干
description: 单步表第 7 到第 9 步留下的悬案在这一页结案，IT 指令给最多四条指令排班，条件后缀消费 xPSR 里的标志位，gcc 生成的 max 函数给您看编译器是怎么用它写 if 的。
chapter: 2
order: 6
tags:
  - blue-pill
  - cortex-m3
difficulty: intermediate
---

# IT 块：if 不跳转也能干

上一页[一个字里住着三个寄存器](./05-xpsr-and-thumb)把 xPSR 逐位拆完了。EPSR 那一行咱们只列了名没细拆，里面装着的几位 IT 进度，咱们当时按住留给了这一页，这一页咱们就把它们补讲完。债主是[单步表那一页](./03-single-step)的第 7 到第 9 步：过了 `ite eq`，咱们看到 `moveq r4, #0x44` 执行了，r4 变成了 `0x00000044`，没执行的 `movne r5, #0x55` 让 r5 保持 0，可 PC 的步子一步没停，您看第 9 步，它照样前进到了 `0x08000054`。指令被取到了、译码了、然后没执行，它占着自己的位置、走自己的流水、就是不产生效果。咱们把这套机制正面讲清楚，它的名字叫 IT 块，是 Thumb-2 的条件执行机制。

## IT 指令自己不干活，干的是排班

`it` 是 If-Then 的缩写，咱们认它的时候别指望它搬数据或者运算，它干的活是排班：排的班最多四条，每条按各自的条件后缀决定执行不执行<RefLink id="1" preview="ARM DDI 0403E.e, A7.7.38 IT：If Then makes up to four following instructions (the IT block) conditional" />。汇编里的写法您看着有点像套娃，咱们一层层拆给您看：`it eq` 管的是一条，`itt eq` 管的是两条，两条用的都是 eq 这个条件。`ite eq` 管的也是两条，头一条看的是 eq，第二条看的是它的反面 ne。字母 T 的意思是 Then，字母 E 的意思是 Else，三个字母位 X、Y、Z 各管班表里的第二条、第三条和第四条。咱们把常见的几种班表列在下面，您对着 `it` 后面的字母看：

| 写法 | 班表 | 执行的条件 |
| --- | --- | --- |
| `it eq` | 一条 | 第一条在 Z 为 1 时执行 |
| `itt eq` | 两条 | 两条都在 Z 为 1 时执行 |
| `ite eq` | 两条 | 第一条在 Z 为 1 时执行，第二条在 Z 为 0 时执行 |
| `itte eq` | 三条 | 头两条看 Z，第三条看 Z 的反面 |

条件 eq、ne、lt、ge 这些就是 APSR 标志位的组合，咱们把上一页逐位看过的 N Z C V 请出来，就在这里用上了它们。eq 查的是 Z，ne 查的是 Z 的反面，lt 和 ge 看的是 N 和 V 凑在一起的有符号比较结果。块的规范有一条咱们得记，块内的每条指令都得带着条件后缀，后缀要么跟 `it` 的条件相同、要么是它的逻辑反面，T 和 E 的位置替您决定是哪一种<RefLink id="2" preview="PM0056 Rev 7, 3.8.7 IT：Each instruction inside the IT block must specify a condition code suffix that is either the same or logical inverse as for the other instructions in the block" />。单步表里 `ite eq` 排的班，咱们读起来就是相等走 `moveq`、不等走 `movne`。

排班的进度自己也有个住处，咱们去那儿看一眼。咱们想知道块内进行到第几条、各条该执行还是该跳过，架构上记在 EPSR 的 IT[7:0] 位里，架构手册给它起了个名字叫 ITSTATE。咱们能看出它的高三位存的是这个块的基础条件，低五位记着块的大小和走到哪了，咱们每过一条就能看见它挪一格<RefLink id="1" />。上一页咱们在 xPSR 的表格里见过的那几位 IT 进度，说的就是它们，IT[7:0] 是架构手册给的抽象名，真身是上一页表格里 EPSR 列出的六个位。异常要是正好插进块中间的话，咱们也不用慌，因为这几位是随着 xPSR 一起被压进栈的，异常回来的时候照着它们接着数，块不会因为中途被打断就乱了班<RefLink id="2" preview="PM0056 Rev 7, 3.8.7 IT：Exceptions can be taken between an IT instruction and the corresponding IT block, or within an IT block ... execution of the IT block resumes correctly" />。

真板上这批读数咱们还没亲手看过，模板咱们留在这儿：

::: details 实验记录（待补）
验证层：真板（咱们手里的 Blue Pill，咱们接上 ST-Link（ST 家的烧录与调试探针，电脑和板子中间的那一小块）之后，用调试器一步步地跑）。
要观察什么：咱们把 tour.s 烧进板子，单步走到 `ite eq` 刚过、`moveq` 还没执行的位置，请调试器把 xPSR 的读数报给咱们。
预期现象：咱们应当看到 xPSR 高位里 IT 进度那几位不是 0，说明咱们正走在块里。咱们单步跨过 `moveq` 之后再读，这几位就挪了一格。
手册依据：Armv7-M 架构手册 A7.3.3 节写的是 ITSTATE 位装着 IT 块的基础条件和进度，B1.1.4 节写的是 EPSR 里有 ICI/IT 位。
记录：这行写的是预期，咱们还没在开发板上看过读数。
:::

## 为什么不干脆用跳转

您可能会问，跳转也能干出同样的效果，`cmp` 之后接一条条件跳转、跳过不要的指令就行，老程序都是这么写的，那咱们为什么要发明 IT 块。差别在于跳转是流水线的麻烦事：顺序取着的指令突然要换地方，前面取好的得作废，这笔代价下一章讲流水线的时候咱们算，算的就是取好的指令作废了几条。IT 块让短的 if 变成了原地执行或不执行，咱们盯着 PC 看，它的步子一步没跳，单步表里的 PC 从 `0x08000050` 走到 `0x08000054`，走的还是每条 2 字节的平常步子。

咱们拿编译器验一遍。咱们写一个再普通不过的 max 函数，把它存成了 it.c：

```c
int max(int a, int b) {
    return a < b ? b : a;
}
```

编译加反汇编的活，咱们两条命令就干完了：

```console
$ arm-none-eabi-gcc -mcpu=cortex-m3 -mthumb -Os -c it.c -o it.o
$ arm-none-eabi-objdump -d it.o

it.o:     file format elf32-littlearm

Disassembly of section .text:

00000000 <max>:
   0:	4288      	cmp	r0, r1
   2:	bfb8      	it	lt
   4:	4608      	movlt	r0, r1
   6:	4770      	bx	lr
```

gcc 一声不吭就用了 IT：`cmp` 比出 r0 和 r1 的大小，`it lt` 排了一条班，小于的时候 `movlt` 把 r1 换进 r0，咱们看着整个 if 一步没跳就走完了。咱们要是自己写 C，咱们全程看不见它的身影，因为它藏在编译器的日常产出里，gcc 的汇编器就会替您自动补条件指令需要的 IT，您不用手写。不过手册提醒过，这要看您用的是哪家汇编器，别家未必替您补<RefLink id="2" />。咱们读反汇编的时候认得它，就够了。

## 块内的限制和禁区

咱们要自己写汇编的话，有几条要记的限制，咱们得说准。条件跳转 B<条件> 是唯一不靠 IT 也能带条件的指令，它是可以进块的，但咱们得记下它进去之后必须排在块内最后一条<RefLink id="2" />。它进块还有个附带的好处，咱们能从表里读出来：块外的条件跳转射程是正负 1MB，进了块能拿到正负 16MB 的长射程，代价是走 32 位的宽编码<RefLink id="2" preview="PM0056 Rev 7, Table 31：Bcond label (outside IT block) −1 MB to +1 MB，Bcond label (inside IT block) −16 MB to +16 MB" />。

禁区咱们也得认。手册给咱们划了名单，IT 自己、CBZ、CBNZ、CPSID 和 CPSIE 都进不了块。凡是改 PC 的指令咱们也得留神，BL、BX、带 PC 的加载和弹栈这些，要么待在块外，要么守在块内的最后一条。还有一条最要紧的：咱们不许跳进块中间，唯一的例外是异常返回时硬件自己把执行点接回去<RefLink id="2" />。其余的细则，ARMv7-M 架构手册和 ST 的 Cortex-M3 编程手册的 IT 页都列着，咱们用的时候查。

排班这套机制的另一头还牵着异常：异常打断 IT 块时硬件怎么保存进度、回来怎么接着数，答案要用进异常时的栈帧才说得全，栈帧的底细您到异常与中断一站的[进入异常时硬件压了哪八个字](../../04-exceptions/01-exception-model/03-hardware-stacking)那页里看。到时候咱们还是拿 SysTick 定时器中断打断 IT 块的小实验，回来咱们把两边对一遍。这一页把单步表欠下的悬案结了，下一页咱们去[Thread 与 Handler](./07-thread-and-handler)，认编程模型里最后一件没讲的：处理器换班和特权的规范。

<ReferenceCard>
  <ReferenceItem
    id="1"
    author="Arm Limited"
    title="Armv7-M Architecture Reference Manual (ARM DDI 0403E.e)"
    publisher="Arm"
    year="2021"
    chapter="A7.7.38 IT, A7.3.3 ITSTATE"
    quotes="If Then makes up to four following instructions (the IT block) conditional. The conditions for the instructions in the IT block can be the same, or some of them can be the inverse of others. || IT[7:5] Holds the base condition for the current IT block. || IT[4:0] Encodes: The size of the IT block."
  />
  <ReferenceItem
    id="2"
    author="STMicroelectronics"
    title="PM0056: STM32F10x Cortex-M3 programming manual"
    publisher="ST"
    year="2018"
    chapter="3.8.7 IT, 3.8.5 Branch instructions"
    quotes="The IT instruction makes up to four following instructions conditional. || Exceptions can be taken between an IT instruction and the corresponding IT block, or within an IT block ... execution of the IT block resumes correctly. || Bcond is the only conditional instruction that is not required to be inside an IT block. However, it has a longer branch range when it is inside an IT block. || The following instructions are not permitted in an IT block: IT, CBZ and CBNZ, CPSID and CPSIE."
  />
</ReferenceCard>
