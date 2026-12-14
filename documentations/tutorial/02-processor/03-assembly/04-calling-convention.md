---
title: 调用约定：参数走 r0 到 r3，r4 是借来的
description: 一段 C 和一段汇编互相调用时要讲好的分工，参数与返回值的座位，r4 到 r11 用了要还原，咱们亲手写一个汇编版 my_strlen 从 C 里调它。
chapter: 2
order: 4
tags:
  - blue-pill
  - cortex-m3
difficulty: intermediate
---

# 调用约定：参数走 r0 到 r3，r4 是借来的

[上一页](./03-barrel-shifter)咱们把移位捎在指令里的便宜认过了，gcc 替咱们算下标的那一行 `lsl #2` 咱们也见过了。这一页咱们兑现两张欠了两章的欠条：C 语言的硬件侧面那一章里，咱们看 led_on 的反汇编时发现头一个参数走的是 r0，编程模型那一章的 work 拿 r0 当输入又当输出，当时的细节都留给了处理器本体，现在就是细看的时候。一段 C 和一段汇编碰上要互相调用的场合，两边得讲好的东西不少：参数放在哪、返回值放在哪、哪些寄存器归谁保存。这套约定的正名叫 AAPCS，它的全称就是 Procedure Call Standard for the ARM Architecture，咱们把它直译成 ARM 家的过程调用标准。编译器按它的意思生成代码，咱们手写的函数也得按它办事，谁要是失了约，bug 就藏在谁的代码里等着下一次调用发作。

这套约定一句话咱们装得下：参数从 r0 起按座次传，返回值走的还是 r0 的座，r4 到 r11 是被调方要原样归还的，别的随便用。分工表咱们摆开是这样：

| 寄存器 | 身份 | 保存责任在谁 |
| --- | --- | --- |
| r0 到 r3 | 参数与返回值的座次（a1 到 a4） | 调用方，被调方可以随便改 |
| r4 到 r11 | 被调方的自留地（v1 到 v8） | 被调方，动了就要还原 |
| r12（ip） | 调用之间的草稿 | 调用方 |
| r13 到 r15 | sp、lr、pc 三个专职 | 编程模型那一章认过 |

表里括号中的 a1 到 a4、v1 到 v8 是 AAPCS 文档给这几位起的别名记法，a 打头的是参数座，v 打头的是自留地<RefLink id="2" preview="AAPCS, Core registers 一节的寄存器表：r0-r3 记作 a1-a4，r4-r11 记作 v1-v8" />，咱们正文里照旧用编号叫。一次调用里座位怎么坐、回家路怎么走，咱们画成了下面这幅示意图：

```mermaid
flowchart LR
    C["调用方 caller"] -->|"参数一到四：r0 到 r3<br/>第五个起：压上栈<br/>bl 跳走，lr 记下回家的路"| F["被调方 callee"]
    F -->|"返回值放 r0<br/>r4 到 r11 原样归还<br/>bx lr 回家"| C
```

## gcc 替咱们验一遍座次表

约定念完了，咱们不背它，拿真代码来对：gcc 按约定的意思生成代码，它生成的样子就是约定的样子。咱们写两个加法的函数，一个的参数有四个，另一个的参数有五个，然后咱们都用 -O2 编出来：

```c
int sum4(int a, int b, int c, int d)
{
    return a + b + c + d;
}

int sum5(int a, int b, int c, int d, int e)
{
    return a + b + c + d + e;
}
```

```console
$ arm-none-eabi-gcc -mcpu=cortex-m3 -mthumb -O2 -c sumargs.c -o sumargs.o
$ arm-none-eabi-objdump -d sumargs.o

sumargs.o:     file format elf32-littlearm

Disassembly of section .text:

00000000 <sum4>:
   0:	4408      	add	r0, r1
   2:	4410      	add	r0, r2
   4:	4418      	add	r0, r3
   6:	4770      	bx	lr

00000008 <sum5>:
   8:	4408      	add	r0, r1
   a:	4410      	add	r0, r2
   c:	4418      	add	r0, r3
   e:	9b00      	ldr	r3, [sp, #0]
  10:	4418      	add	r0, r3
  12:	4770      	bx	lr
```

sum4 的四行就是座次表本身：r0 到 r3 各坐一个参数，加完的答案留在 r0，回家的路交给末尾的 bx lr 走。sum5 的第五个参数没有座位了，它走的是栈：头三条加法进门就做完了，接着才轮到 `ldr r3, [sp, #0]` 把 e 从栈顶捞了回来。那第五个参数是谁放上去的？咱们把调用方也编出来看：

```c
extern int sum5(int a, int b, int c, int d, int e);

int call5(void)
{
    return sum5(1, 2, 3, 4, 5);
}
```

```console
$ arm-none-eabi-gcc -mcpu=cortex-m3 -mthumb -O2 -c caller.c -o caller.o
$ arm-none-eabi-objdump -d caller.o

caller.o:     file format elf32-littlearm

Disassembly of section .text:

00000000 <call5>:
   0:	f04f 0c05 	mov.w	ip, #5
   4:	b500      	push	{lr}
   6:	b083      	sub	sp, #12
   8:	2304      	movs	r3, #4
   a:	2203      	movs	r2, #3
   c:	2102      	movs	r1, #2
   e:	f8cd c000 	str.w	ip, [sp]
  12:	2001      	movs	r0, #1
  14:	f7ff fffe 	bl	0 <sum5>
  18:	b003      	add	sp, #12
  1a:	bd00      	pop	{pc}
```

call5 的准备动作咱们读下来就是分工表的实操。`mov.w ip, #5` 把第五个参数装进了草稿寄存器，`sub sp, #12` 开出的 12 个字节里，放参数的只占 4 个，多出来的 8 个出自 gcc 的分配习惯。AAPCS 对公开接口只提了一条栈上的硬要求，SP 得是 8 的倍数，咱们平时就说栈对齐到 8 字节<RefLink id="2" preview="AAPCS, Stack constraints at a public interface：SP mod 8 = 0" />，push {lr} 之后栈只减了 4 个字节，再减 4 个就回到了对齐，gcc 把栈上传参的地方按 8 的倍数取整、再补上保对齐的零头，多减的部分就是这么来的。咱们把 5 到 8 个参数的调用方各编了一个，栈上的参数实际占 4、8、12、16 字节，sub sp 开出的依次是 12、12、16、20，取整和保对齐的零头都在里头。`str.w ip, [sp]` 把参数放了上去，然后才轮到 r0 到 r3 坐进各自的座位，bl 也就跟着出发了。调用完的 `add sp, #12` 是调用方自己在收栈，参数的上栈、栈的回收，全由调用方包了，谁开的场谁收场。

两张欠条到这儿付清了。C 语言的硬件侧面那一章里 led_on 的头一个参数 gpio 走 r0，咱们现在知道那是座次表的第一个座位。编程模型那一章的 work 拿 r0 当输入又当输出，咱们现在能说全它为什么行：r0 是参数座次的头一位，也是返回值的座位，一个寄存器身兼了两职，短函数的进和出都走它。

## 动手写一个：从 C 调进咱们自己的汇编

座次表看懂了，咱们亲手写一个真用得上的。活咱们挑 strlen，咱们看中的就是它短，咱们平时在 C 标准库里也天天用它，汇编版的每个动作咱们都看得见。启动和函数咱们写在 strlen.s，调用方写在 C 的那一边：

```asm
    .syntax unified
    .cpu cortex-m3
    .thumb

    .section .isr_vector, "a", %progbits
    .align 2
    .word 0x20005000          /* initial SP, top of 20K SRAM */
    .word Reset_Handler       /* reset vector */

    .section .text
    .thumb_func
    .global Reset_Handler
Reset_Handler:
    bl   main                 /* the C world takes over */
park:
    b    park                 /* if main ever comes back, wait here */

    .thumb_func
    .global my_strlen
    /* unsigned int my_strlen(const char *s) */
my_strlen:
    push {r4, lr}             /* r4 is callee-saved: borrow it, then return it */
    movs r4, #0               /* r4 = index */
scan:
    ldrb r3, [r0, r4]         /* r3 = s[index], byte zero-extended */
    cmp  r3, #0               /* hit the terminator? */
    beq  done
    adds r4, r4, #1           /* index++ */
    b    scan
done:
    mov  r0, r4               /* the answer travels back in r0 */
    pop  {r4, pc}             /* restore r4, jump home */
```

```c
unsigned int my_strlen(const char *s);

int main(void)
{
    volatile unsigned int n;

    n = my_strlen("M3");
    for (;;)
        ;
}
```

几个写法的讲究咱们交代在前面。my_strlen 是用 `.thumb_func` 标过的，链接器才会给它带末位 1 的地址，这是编程模型那一章讲过的机关。函数里咱们拿 r4 当下标，它是被调方的自留地，但咱们借之前得打借条，所以抢在动 r4 的前头，`push {r4, lr}` 把它和回家的路一起存好。收工的时候 `mov r0, r4` 把答案放进返回值的座位，`pop {r4, pc}` 一次还清了两样东西，pc 是跳转的目标，pop 装它的时候要过末位标签那一道检查，这道检查咱们在流水线那一章认过。编译链接的活三步走完，三步的分工是 gcc 编 C、as 编汇编、ld 做链接：

```console
$ arm-none-eabi-gcc -mcpu=cortex-m3 -mthumb -O0 -c strlen_main.c -o strlen_main.o
$ arm-none-eabi-as -mcpu=cortex-m3 -mthumb -o strlen.o strlen.s
$ arm-none-eabi-ld -T f103.ld -o strlen.elf strlen_main.o strlen.o
$ arm-none-eabi-objdump -d strlen.elf

strlen.elf:     file format elf32-littlearm

Disassembly of section .text:

08000008 <main>:
 8000008:	b580      	push	{r7, lr}
 800000a:	b082      	sub	sp, #8
 800000c:	af00      	add	r7, sp, #0
 800000e:	4803      	ldr	r0, [pc, #12]	@ (800001c <main+0x14>)
 8000010:	f000 f809 	bl	8000026 <my_strlen>
 8000014:	4603      	mov	r3, r0
 8000016:	607b      	str	r3, [r7, #4]
 8000018:	e7fe      	b.n	8000018 <main+0x10>
 800001a:	bf00      	nop
 800001c:	08000038 	.word	0x08000038

08000020 <Reset_Handler>:
 8000020:	f7ff fff2 	bl	8000008 <main>

08000024 <park>:
 8000024:	e7fe      	b.n	8000024 <park>

08000026 <my_strlen>:
 8000026:	b510      	push	{r4, lr}
 8000028:	2400      	movs	r4, #0

0800002a <scan>:
 800002a:	5d03      	ldrb	r3, [r0, r4]
 800002c:	2b00      	cmp	r3, #0
 800002e:	d001      	beq.n	8000034 <done>
 8000030:	3401      	adds	r4, #1
 8000032:	e7fa      	b.n	800002a <scan>

08000034 <done>:
 8000034:	4620      	mov	r0, r4
 8000036:	bd10      	pop	{r4, pc}
 8000038:	Address 0x8000038 is out of bounds.
```

C 那一侧的 main 一共九条指令，咱们逐条认。`push {r7, lr}` 是 gcc 自己的序幕，r7 是它挑的帧指针，也在 r4 到 r11 的保存区里。随后的 `sub sp, #8` 给局部变量 n 开出栈位，n 只占了 4 字节，多出来的一半也是在保 8 字节对齐的整。`add r7, sp, #0` 把帧指针安在了栈顶。`ldr r0, [pc, #12]` 从字面量池把串的地址装进了 r0，字面量 0x08000038 指的地方就是“M3”三个字节（4d 33 00）的住处，参数这就上了座。bl 出发了，回来以后咱们看 `mov r3, r0` 把返回值接住，`str r3, [r7, #4]` 跟着把返回值存进咱们开的那个局部变量 n，然后 main 就停进了死循环。停在 800001a 的 nop 是汇编器给字面量池垫的对齐字，流水线那一章的 pcrd.elf 尾巴上咱们见过同款。反汇编的末行还印了一句 Address 0x8000038 is out of bounds，这句界外同样是咱们真跑出来的。串的三个字节住进了 .text 的尾巴，咱们数一下，段长凑成了 0x33 个字节，0x8000038 后头咱们数下来就只剩 3 个字节，objdump 想按词读而读不满，就报了这句界外。咱们把尾巴补齐 4 个字节再编一遍，它印出来的就是一行 .word 0x0000334d，小端读回去的还是串的三个字节加补上的一个零。

## 单步表看一场完整的调用

函数进出的座次，光看反汇编是静态的，咱们拍一张单步表让它动起来，看的列是步数、pc、r0、r3、r4、sp、lr：

```console
$ for n in $(seq 0 26)
  do
    /home/charliechen/micro-forge/build/micro-forge run strlen.elf \
        --max-steps $n --snapshot-json s$n.json 2>/dev/null
    jq -r --argjson n $n '[$n, .cpu.pc, .cpu.regs.r0, .cpu.regs.r3, .cpu.regs.r4,
        .cpu.sp, .cpu.lr] | @tsv' s$n.json
  done
0	0x08000020	0x00000000	0x00000000	0x00000000	0x20005000	0xffffffff
1	0x08000008	0x00000000	0x00000000	0x00000000	0x20005000	0x08000024
2	0x0800000a	0x00000000	0x00000000	0x00000000	0x20004ff8	0x08000024
3	0x0800000c	0x00000000	0x00000000	0x00000000	0x20004ff0	0x08000024
4	0x0800000e	0x00000000	0x00000000	0x00000000	0x20004ff0	0x08000024
5	0x08000010	0x08000038	0x00000000	0x00000000	0x20004ff0	0x08000024
6	0x08000026	0x08000038	0x00000000	0x00000000	0x20004ff0	0x08000014
7	0x08000028	0x08000038	0x00000000	0x00000000	0x20004fe8	0x08000014
8	0x0800002a	0x08000038	0x00000000	0x00000000	0x20004fe8	0x08000014
9	0x0800002c	0x08000038	0x0000004d	0x00000000	0x20004fe8	0x08000014
10	0x0800002e	0x08000038	0x0000004d	0x00000000	0x20004fe8	0x08000014
11	0x08000030	0x08000038	0x0000004d	0x00000000	0x20004fe8	0x08000014
12	0x08000032	0x08000038	0x0000004d	0x00000001	0x20004fe8	0x08000014
13	0x0800002a	0x08000038	0x0000004d	0x00000001	0x20004fe8	0x08000014
14	0x0800002c	0x08000038	0x00000033	0x00000001	0x20004fe8	0x08000014
15	0x0800002e	0x08000038	0x00000033	0x00000001	0x20004fe8	0x08000014
16	0x08000030	0x08000038	0x00000033	0x00000001	0x20004fe8	0x08000014
17	0x08000032	0x08000038	0x00000033	0x00000002	0x20004fe8	0x08000014
18	0x0800002a	0x08000038	0x00000033	0x00000002	0x20004fe8	0x08000014
19	0x0800002c	0x08000038	0x00000000	0x00000002	0x20004fe8	0x08000014
20	0x0800002e	0x08000038	0x00000000	0x00000002	0x20004fe8	0x08000014
21	0x08000034	0x08000038	0x00000000	0x00000002	0x20004fe8	0x08000014
22	0x08000036	0x00000002	0x00000000	0x00000002	0x20004fe8	0x08000014
23	0x08000014	0x00000002	0x00000000	0x00000000	0x20004ff0	0x08000014
24	0x08000016	0x00000002	0x00000002	0x00000000	0x20004ff0	0x08000014
25	0x08000018	0x00000002	0x00000002	0x00000000	0x20004ff0	0x08000014
26	0x08000018	0x00000002	0x00000002	0x00000000	0x20004ff0	0x08000014
```

咱们顺着表把分工的表演看一遍。第 5 步的 ldr 把串地址装进了 r0，参数这就位了。第 6 步的 bl 出了发，lr 装上的是 0x08000014，正是 main 里 bl 的下一条。第 7 步的 push 把 sp 从 0x20004ff0 压到了 0x20004fe8，r4 在函数开头就存好了，分工表要求被调方做的保存动作，就是这一步的 push 做掉的。第 9 到 19 步循环了三轮，咱们看着 r3 依次装上 0x4d、0x33、0，读到的正是 M、3 和结尾的零，r4 从 0 数到了 2。第 22 步的 `mov r0, r4`，让答案 2 坐进了返回值的座位。第 23 步的 pop 一次还两样，r4 还原成了 0，sp 回到了 0x20004ff0，pc 回到了 0x08000014。第 24 步 main 的 `mov r3, r0` 把返回值接住。进与出的座次、借与还的往来，咱们每一步都对上了分工表的安排。

表里有一处咱们认过的仪器脾气要标出来：两处 bl 写下的 lr 都是偶数（0x08000024、0x08000014），真芯片上 bl 写的是下一条地址再或上 1，末位的 1 是 Thumb 的标签。模拟器的 32 位 bl 漏写了末位，pop 往 pc 里装数的时候也不查标签，两头都松了手，程序照样跑完了。咱们在流水线那一章的仪器册子里读到过 bl 写 LR 不带标签的松，pop 的松是咱们顺着刚才的表现看到的，咱们看表时心里有数就行。

::: details 实验记录（待补）
验证层：真板（咱们手里的开发板，用调试器读寄存器的读数就行）。
要观察什么：咱们在真板上跑同一个 strlen.elf，单步停在 bl 的下一条，读 LR 的值。
预期现象：咱们读回来的 LR 末位应当是 1，也就是 0x08000015 那样的奇数地址，因为手册里的 T 位标的就是 Thumb 状态，咱们见到的值应当带着它。
手册依据：Armv7-M 架构手册 A7.7.19 BL 的 Operation 一节，里面写明 bl 把下一条指令地址的末位置 1 装进 LR，T 位的判定咱们照流水线章 04 页核过的表认。
记录：待填的模板，咱们还没在开发板上验证过。
:::

## 真固件也在守约

约定也不是咱们玩具程序的家规。真固件里的 HAL_InitTick 进门没几步就是 `push {r4, lr}`（咱们在黄金模板里翻到它住在 0x08000228），黄金模板的 main 进门头一条是 `stmdb sp!, {fp, lr}`（住在 0x0800010c），fp 就是 r11 的别名。gcc 挑帧指针的口味随版本和优化在变，r7 和 r11 都干过这一行的活，两位都在 r4 到 r11 的保存区里，当帧指针的待遇就是被保存。咱们翻过的每个 C 函数都在守约，今天咱们才认出大家签的是同一份合同。

手里有了分工表，编程模型那一章提过的另一件事咱们也能看懂了：进异常时硬件自动压栈的八个字，名单是 xPSR、PC、LR、R12、R3 到 R0 这样的座次。Armv7-M 架构手册的这一段咱们念着很直白，硬件压下的这组现场是按 AAPCS 摆的，中断处理函数自己照样可以是个守约的 C 函数<RefLink id="1" preview="ARM DDI 0403E.e, B1.5.6 Exception entry behavior：The stacked context supports the Arm Architecture Procedure Calling Standard (AAPCS)" />。咱们对照分工表一读就明白，r0 到 r3 是参数、r12 是草稿、lr 是回家的路，八个字恰好是一次调用现场的全部残余，硬件替中断处理函数把现场接住了。压栈的完整次序、八个字各自怎么用，异常与中断那一章咱们对着现场慢慢读。

还有一个边角咱们要交代，它跟守约有关：Reset_Handler 这样的函数自己把 r0 到 r4 当草稿一路使了下来，保存的事一个没做。它的特权来自一个事实，调用约定保护的是调用方，而它的调用方压根不存在。它调用的 SystemInit、__libc_init_array（C 标准库里替咱们挨个跑全局构造函数的初始化例程）、main 照样在约定之内办事，出格的只有它自己。启动文件那一页咱们把 Reset_Handler 读下来，到时候咱们今天的分工表正好能接上它。

分工表到这儿就摆全了，参数怎么上座、r4 怎么借怎么还，您都见过真的了。函数的代码在内存里还欠着一件本分的事，地址要落在格子上，[下一页](./05-alignment)咱们看四字节对齐是谁在守、违反了又会怎样。

<ReferenceCard>
  <ReferenceItem
    id="1"
    author="Arm Limited"
    title="Armv7-M Architecture Reference Manual, ARM DDI 0403E.e"
    publisher="Arm"
    year="2018"
    chapter="B1.5.6 Exception entry behavior"
    quotes="The stacked context supports the Arm Architecture Procedure Calling Standard (AAPCS). This means the exception handler can be an AAPCS-compliant procedure."
  />
  <ReferenceItem
    id="2"
    author="Arm Limited"
    title="Procedure Call Standard for the Arm Architecture (AAPCS)"
    publisher="Arm"
    year="2021"
    chapter="Core registers; Stack constraints at a public interface"
    quotes="The first four registers r0-r3 (a1-a4) are used to pass argument values into a subroutine and to return a result value from a function || SP mod 8 = 0. The stack must be double-word aligned."
  />
  <ReferenceItem
    id="3"
    author="STMicroelectronics"
    title="PM0056: STM32F10x Cortex-M3 programming manual"
    publisher="ST"
    year="2018"
    chapter="2.3.7 Exception entry and return"
    quotes="The stack frame contains the following information: R0-R3, R12, Return address, PSR, LR."
  />
</ReferenceCard>
