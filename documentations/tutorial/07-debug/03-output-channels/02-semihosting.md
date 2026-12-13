---
title: 半主机
description: 半主机靠一条 BKPT 断点指令把请求交给调试器代办，输出因此落在调试器的控制台里。这一页讲清调用约定、本机反汇编出来的样子，以及为什么没有调试器接着时它会停在死循环里。
chapter: 7
order: 2
tags:
  - toolchain
  - debug
difficulty: intermediate
---

# 半主机

上一页咱们看的 [ITM 与 SWO 跟踪](./01-itm-and-swo)有一条硬性前提：SWO 引脚得接出来，调试硬件也得有跟踪的支持。这一页咱们要看的半主机（semihosting）把这个前提也省了，它不走任何额外的引脚，因为替它传话的就是调试器本身。咱们在这一页回答三个问题：半主机是什么，它靠什么把输出送给调试器，以及为什么这套东西在没有调试器接着的开发板上会把程序停住。

## 半主机是什么

咱们翻 Arm 的半主机规范，它开篇就把机制讲得很直白：半主机由一组约定好的软件指令实现，而这些指令会从程序控制流里产生异常，应用程序跟着发起了半主机调用，调试代理（debug agent）接住了异常，由它负责与主机的通信<RefLink id="1" preview="Semihosting for AArch32 and AArch64：半主机由产生异常的软件指令实现，调试代理接住异常并与主机通信" />。

咱们把这句规范展开成动作。您在固件里想打印一个字符串，固件就不去碰任何串口的寄存器，它只是执行一条双方约好的指令，处理器于是触发了异常。异常这边的接手人是调试代理，您可以把它理解成调试器软件派驻在板端的接应。它看到异常里带的请求，就通过调试口把请求送到咱们开发固件的电脑上，电脑把字节显示在调试器的控制台窗口里，调试代理再把结果带回去给您。所以咱们追踪一个字符串的旅程，会发现它从芯片里出发、穿过调试线、落在 GDB 或者 OpenOCD 的窗口里，全程没有一个外设的参与。

[系统调用桩那一页](../../06-linking-and-runtime/03-c-runtime/02-syscalls-and-specs)咱们见过 nosys 给 `_write` 配的假货，它把请求原样吞掉了，所以 printf 一个字都不出。半主机能把 `_write` 这个空补上：您把 `_write` 的函数体改成发一次半主机调用，printf 的字节就顺着调试线出去了。OpenOCD 和多数商用调试器都实现了这套协议，所以这个办法在调试期特别省事，您在板子上连串口线都可以不接。

## 一条断点指令加一个功能号

咱们来看调用约定，它只有两样东西：一条指令和一个约定的编号。规范列了一张指令表，咱们的 Cortex-M3 属于 M Profile 这一栏，用的指令是 `BKPT #0xAB`，它对应的编码是 `0xBEAB`<RefLink id="2" preview="Semihosting 规范的 Trap Instructions 表：M Profile 在 T32 下用 BKPT #0xAB，编码 0xBEAB" />。BKPT 是断点指令的一种，调试器往代码里塞软件断点用的也是它，imm8 这个立即数硬件本身是不看的，它是留给软件约定含义用的，半主机这边约定了这个数必须是 0xAB。

规范也定好了参数怎么带。32 位下咱们把调用的编号放在 R0，参数的传递走 R1，多数操作的参数是一个指向数据块的指针，结果回到 R0<RefLink id="3" preview="Semihosting 规范的 Registers and field size 表：32 位时操作号在 R0、参数在 R1、返回值在 R0" />。常用的调用号咱们挑几个出来给您：`SYS_WRITEC`（0x03）往调试通道写一个字符，`SYS_WRITE0`（0x04）写一个以空字符结尾的字符串，`SYS_OPEN`（0x01）替您在电脑那边开文件，`SYS_READ`（0x06）替您读回数据，`SYS_EXIT`（0x18）替您结束程序<RefLink id="4" preview="Semihosting 规范各操作一节：SYS_WRITE0 把空字符结尾的字符串写到调试通道" />。printf 走到出口的最后一跳，通常走的是 SYS_WRITE0 或者 SYS_WRITE，字符串本身放在固件的内存里，R1 装它的地址，调试代理停机之后就自己去取了。

## 咱们在电脑上把这条指令反汇编出来

笔者在临时目录里写了一个最小的半主机调用函数，咱们下面贴的这段代码总共两个函数，仓库的 `.dsh/rewrite/scratch/02-semihosting/` 下有原文：

```c
typedef unsigned int uint32_t;

/* 最小的半主机调用：R0 放操作号，R1 放参数，执行 BKPT 0xAB */
static inline int semihost_call(int op, void *arg)
{
    register int r0 __asm__("r0") = op;
    register void *r1 __asm__("r1") = arg;
    __asm__ volatile("bkpt 0xAB" : "+r"(r0) : "r"(r1) : "memory");
    return r0;
}

/* SYS_WRITE0 (0x04)：把一个以 '\0' 结尾的字符串送给调试器 */
void semihost_write0(const char *s)
{
    semihost_call(0x04, (void *)s);
}
```

咱们把编译命令和反汇编命令分开跑，这里用的是优化开的版本，汇编出来的结果最干净：

```bash
arm-none-eabi-gcc -mcpu=cortex-m3 -mthumb -O2 -c semihost.c -o semihost-o2.o
arm-none-eabi-objdump -d semihost-o2.o
```

```output
semihost-o2.o:     file format elf32-littlearm


Disassembly of section .text:

00000000 <semihost_write0>:
   0:	4601      	mov	r1, r0
   2:	2004      	movs	r0, #4
   4:	beab      	bkpt	0x00ab
   6:	4770      	bx	lr
```

您对着看，四条指令把这套约定一步一步走了出来。`mov r1, r0` 把字符串地址挪进参数寄存器 R1，咱们看到 `movs r0, #4` 把调用号 0x04（SYS_WRITE0）放进了 R0，然后就是指令的本体 `beab`，反汇编器把它注成了 `bkpt 0x00ab`。`beab` 这个编码跟规范指令表里的 `0xBEAB` 逐位对上了，所以咱们看到的半主机调用落在芯片上就是两个字节，它看着跟调试器插的软件断点没有区别，区别只在约定这件事：0xAB 是半主机这边约定好的值，调试器一看到它就明白了，这回要办的是咱们的半主机请求。它自己插断点时用的立即数，那是调试器软件自己约定的事，规范里只保证了硬件不检查这个数。另一样要分清的是硬件断点，它走的是 FPB。

咱们又查了一件事：黄金模板固件里有没有半主机的调用指令。对模板编出来的 ELF 全量反汇编再数一遍：

```bash
.dsh/rewrite/tools/firmware_probe.sh objdump -d | grep "beab"
```

```output
grep exit: 1
```

grep 的退出码是 1，咱们一个匹配都没有数到。这个结果符合咱们的预期，因为黄金模板里压根就没有 printf 的引用，桩函数就没人用了，半主机调用自然也就不存在了。这也给了您一个排查办法：自己往工程里加了半主机调用之后，拿同样的 grep 数一遍，您数得到 `beab` 就说明代码真编进去了。

## 没有调试器接着时，它停在哪

前面说的美好都建立在一个前提上：异常旁边真有一个调试代理在等。这个前提不在了会怎样，咱们去问架构手册。手册在调试事件一节写着：BKPT 指令不会进入调试的停机状态，如果没有产生 DebugMonitor 的异常，升级成的是 HardFault 或者 Lockup<RefLink id="5" preview="ARM DDI 0403E.e, C1.5 Debug event behavior：BKPT 在不停机也无 DebugMonitor 时升级为 HardFault 或 Lockup" />。

咱们把这个过程跟黄金模板对上。调试器连着的时候，BKPT 产生了调试事件，处理器就停了下来，调试器读 R0 和 R1 拿到了请求，[停下来看寄存器那一页](../02-halt-breakpoints-watchpoints/01-halt-and-registers)讲的 DCRSR 和 DCRDR 就干这个搬运活。调试器不连着的时候，BKPT 的停机没人接，它也没法产生 DebugMonitor 的异常，于是走了升级的路，把自己升级成了 HardFault。黄金模板里 HardFault_Handler 和 Default_Handler 编在同一个地址，都是那个不返回的死循环，咱们用 nm 核过这一点。所以您看到的表现，就是您熟悉的现象：程序一执行到打印，就立刻掉进了死循环，咱们看不到串口有输出，也看不到 LED 闪了，看起来就跟死机了一模一样。

::: details 实验记录（待补）
验证层：真板（咱们手里的开发板，咱们用调试器连着它）。
要观察什么：固件里放一次 SYS_WRITE0 调用，咱们分别在调试器开启半主机支持和关闭支持两种情况下跑，盯着调试器的控制台和程序走向。
预期现象：支持打开的时候，字符串出现在调试器的控制台，程序的执行继续往下走。支持没开的时候，执行到 BKPT 就停在断点上或者掉进了 HardFault，理由是手册里 BKPT 升级的说明。
手册依据：Semihosting for AArch32 and AArch64 的调用约定与 SYS_WRITE0 一节，外加 ARM DDI 0403E.e 的 C1.5 Debug event behavior。
记录：待填的模板，咱们还没在开发板上验证过。您要在真板上试之前，得确认手头的调试器软件支不支持半主机（OpenOCD 这类开源调试器默认不一定开着它，您在板子上跑之前查一下手头版本怎么开），不支持的话程序会在 BKPT 上停住。
:::

## 这一页落在哪

半主机省的是硬件，可代价是它永远拴在调试器上：调试器断开的那一刻，固件里的每一次打印都变成一次 HardFault，所以它只适合开发期，做不了产品里的输出。几条出路的取舍，[下一页的对比](./03-printf-routes-compared)替您摆到一张表里。您想在板子上亲手跑一遍半主机，操作步骤在环境篇的[第一次 GDB 那一页](../../00-foundations/05-golden-template/08-first-gdb)，连上调试器之后的事这一页已经铺垫完了。

<ReferenceCard>
  <ReferenceItem
    id="1"
    author="Arm Limited"
    title="Semihosting for AArch32 and AArch64, ABI release 2026Q3"
    publisher="Arm"
    year="2026"
    chapter="Semihosting overview"
    quotes="Semihosting is implemented by a set of defined software instructions that generate exceptions from program control. The application invokes the appropriate semihosting call and the debug agent then handles the exception. The debug agent provides the required communication with the host."
  />
  <ReferenceItem
    id="2"
    author="Arm Limited"
    title="Semihosting for AArch32 and AArch64, ABI release 2026Q3"
    publisher="Arm"
    year="2026"
    chapter="The semihosting interface, Semihosting Trap Instructions and Encodings 表"
    quotes="M--Profile | T32 | BKPT #0xAB | 0xBEAB"
  />
  <ReferenceItem
    id="3"
    author="Arm Limited"
    title="Semihosting for AArch32 and AArch64, ABI release 2026Q3"
    publisher="Arm"
    year="2026"
    chapter="The semihosting interface, Registers and field size 表"
    quotes="OPERATION NUMBER REGISTER: R0 || PARAMETER REGISTER: R1 || RETURN REGISTER: R0"
  />
  <ReferenceItem
    id="4"
    author="Arm Limited"
    title="Semihosting for AArch32 and AArch64, ABI release 2026Q3"
    publisher="Arm"
    year="2026"
    chapter="SYS_WRITE0 (0x04)"
    quotes="Writes a null-terminated string to the debug channel. || On entry, the PARAMETER REGISTER contains a pointer to the first byte of the string."
  />
  <ReferenceItem
    id="5"
    author="Arm Limited"
    title="Armv7-M Architecture Reference Manual, ARM DDI 0403E.e"
    publisher="Arm"
    year="2021"
    chapter="C1.5 Debug event behavior"
    quotes="The BKPT instruction does not generate an entry to Debug state and, if no DebugMonitor exception is generated, will escalate to HardFault or Lockup."
  />
</ReferenceCard>
