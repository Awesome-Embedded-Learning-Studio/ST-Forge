---
title: 把函数搬进 SRAM 执行
description: 咱们照着 .data 段的写法给链接脚本添一个新段，让函数的装载地址留在 Flash、运行地址落进 SRAM，再用 readelf 和 objdump 把两个地址、搬运和那一跳逐样验给您看。
chapter: 6
order: 1
tags:
  - toolchain
  - linker
difficulty: intermediate
---

# 把函数搬进 SRAM 执行

内存一章里[讲总线矩阵的页面](../../03-memory/02-bus-matrix/02-matrix)给咱们留过一句话，咱们一直记着的：内核取指走的 I-Code 口是直通 Flash 的，函数一旦搬进了 SRAM，取指就得挤 System 口的路，跟外设的访问和 DMA 的搬货排到同一个队里。它还预告过搬函数的实验就排在咱们这一章。今天到齐了，咱们这一页回答三件事：怎么让一个函数真的在 SRAM 里跑起来，为什么有时要这么做，这么做的代价又是什么。

## 为什么要搬，代价又是什么

搬函数的动机，咱们从两个出处里各拿一半。一半是速度的问题：RM0008 的说法是，等待数表示的是系统时钟周期与 Flash 访问时间之比，时钟不高于 24 MHz 的时候是零等待，24 到 48 MHz 的区间插一拍，48 到 72 MHz 的区间插两拍<RefLink id="1" preview="RM0008 Rev 21, Reading the Flash memory 一节" />。咱们跑到 72 MHz 时，每次读 Flash 都得等上两拍的工夫，而 SRAM 那边没有等待的说法，咱们在[存储器物理一章的 SRAM 那一页](../../03-memory/03-memory-physics/04-sram)里逐句对过，数据手册给 1.25 DMIPS/MHz 的标称时，括号里写的条件正是零等待的访问。

另一半的理由更硬：Flash 正在写入的那段时间里，从 Flash 读代码的请求会把 CPU 卡住。PM0075 对编程过程的原文是，如果编程正在进行（BSY 位置位）的时候又发起了读或写的操作，CPU 会一直停到这次主 Flash 的编程结束为止<RefLink id="2" preview="PM0075 Rev 2, 2.3.3 Main Flash memory programming" />。咱们要是想让内核一边擦写 Flash、一边继续跑代码（把写 Flash 的例程本身放进 SRAM 就是常见的做法），这就是最常搬函数的场景。

代价咱们也得认。SRAM 一共 20 KB 的容量，函数搬进去的字节有多少，数据的地盘就少多少。搬运的代码要咱们自己写，没搬完的函数一次都不能执行。还有总线矩阵的页面算过的那笔：SRAM 里的取指走 System 口，所以速度未必占得到便宜。这一手用在写 Flash 期间必须运行的代码上，整段程序都搬是不划算的。

## 两套地址：VMA 和 LMA

咱们在[讲变量初值的那一页](../../05-boot-and-clock/01-from-reset-to-main/04-initial-values-of-variables)里已经跟 VMA 和 LMA 打过照面了，这里把 GNU ld 手册的定义引全。手册说的原话是，可加载的输出段都有两个地址：VMA 是程序运行时段子所在的地址，LMA 是段子被加载进来的地址，多数情况两者是相同的，不同的典型例子是数据装在 ROM 里、开机再复制进 RAM 的做法，这时 ROM 的地址是 LMA，RAM 的地址是 VMA<RefLink id="3" preview="GNU ld 手册, Basic Script Concepts 一节对 VMA 与 LMA 的定义" />。

咱们模板的链接脚本里就躺着一个现成的例子。`.data` 段写的是 `>RAM AT >FLASH`，尖括号给的是运行地址，VMA 落在 RAM 的一侧，`AT >` 给的是加载地址，LMA 落在 Flash 的一侧，启动文件靠 `_sidata = LOADADDR(.data)` 这个符号知道搬运的起点。这套写法的细节，[同一页](../../05-boot-and-clock/01-from-reset-to-main/04-initial-values-of-variables)已经验过一遍了。咱们给函数要做的事，就是把同一招用在代码上：段的内容存在 Flash（那是 LMA），开机搬进 SRAM（那对应的是 VMA），调用时跳到 SRAM 里的地址去执行。给单个输出段配 LMA 的写法，ld 手册的 Output Section LMA 一节给的就是它，原文说 `AT>` 关键字拿内存区的名字做参数，段的加载地址就设成所在区里下一个空闲的地址，再按段的对齐要求对齐<RefLink id="4" preview="GNU ld 手册, Output Section LMA 一节对 AT> 的说明" />。

## 给函数指定段

链接器怎么知道哪个函数归新段管？答案在咱们写的 C 代码里。GCC 手册的 Common Attributes 一节里有一个 `section ("SECTION-NAME")` 条目，原文说它既适用于函数的声明、也适用于变量的声明，咱们在声明时写上它，函数就被放进指定的段里，手册给的最小例子是把 `foobar` 放进名为 `bar` 的段<RefLink id="5" preview="GCC 16.2.0 手册, Common Attributes 节 section 条目" />。咱们照着手册的写法，给一个做加法的演示函数指定 `.ramfunc` 段：

```c
void ramfunc(volatile uint32_t *sink, uint32_t n) __attribute__((section(".ramfunc"), noinline));

/* 这个函数要让链接器放进 SRAM 里跑 */
void ramfunc(volatile uint32_t *sink, uint32_t n) {
  for (uint32_t i = 0; i < n; i++) {
    *sink += i;
  }
}
```

`noinline` 这半个属性是笔者用真编译喂出来的教训。模板的编译开着 `-O2` 和 `-flto`，其中 `-flto` 是链接期优化的开关，编译器把多个目标文件的中间表示合在一起再优化一遍。只写 `section` 属性的时候，函数体小到优化器直接把它内联进了 `main`，段里就一个字节都不剩了。咱们贴一下当时没加 `noinline` 编出来的段头，您看 Size 列的数是 0：

```output
  [ 4] .ramfunc          PROGBITS        2000000c 00200c 000000 00   W  0   0  1
```

内联本身是合法的，但对咱们这个实验是灾难，段空了，后面的验证全堵住了。咱们加上 `noinline` 逼编译器留一份函数体在段里，Size 变成了 0x14，十六进制的 20 字节。模板的编译还开着 `-ffunction-sections`（每个函数单独占一个输入段），也开着 `-Wl,--gc-sections`（链接器把没人引用的输入段当垃圾收走），所以咱们让 `main` 真调用了它，不然这个段编完就没了。

## 链接脚本里添一个段

轮到链接脚本了。咱们把模板整个复制进了 `.dsh/rewrite/scratch/01-run-from-ram/`，这一页的三处改动（给函数加属性、改脚本、`main` 里搬运并调用）全落在副本上，后面的命令也都在这个 scratch 目录里跑。咱们打开副本的 `firmware/STM32F103C8TX_FLASH.ld`，照着 `.data` 的样子在 `.bss` 前面添一个段：

```ld
  /* ── SRAM 里跑的函数：装载地址在 Flash，运行地址在 SRAM ── */
  _siramfunc = LOADADDR(.ramfunc);
  .ramfunc :
  {
    . = ALIGN(4);
    _sramfunc = .;
    *(.ramfunc*)
    . = ALIGN(4);
    _eramfunc = .;
  } >RAM AT >FLASH
```

咱们对着它念一遍。段名 `.ramfunc` 是咱们自己起的，收集规则 `*(.ramfunc*)` 把名字以它开头的输入段全收进来，`-ffunction-sections` 生成的输入段正好符合这个模式。`>RAM AT >FLASH` 和 `.data` 用的是同款写法，VMA 落在 SRAM 的一侧，LMA 排在 Flash 里 `.data` 的加载地址后面。三个符号是给搬运代码用的：`_sramfunc` 和 `_eramfunc` 圈住 SRAM 里的目的地，`_siramfunc` 存的是段在 Flash 里的加载地址。ld 手册的 Builtin Functions 一节对它的说法，是返回指定段的绝对 LMA<RefLink id="6" preview="GNU ld 手册, Builtin Functions 一节对 LOADADDR 的说明" />。

## 启动文件不带它，咱们自己搬

这一步是咱们最容易漏掉的。模板用的启动文件只搬 `.data`：搬运循环的两端是链接脚本里的 `_sdata` 和 `_edata`，链接脚本里的 `_sbss` 到 `_ebss` 之间负责清零，除了搬运和清零两个循环之外，启动代码就不做别的搬运了。这可不是笔者猜的，启动与时钟一章[逐行读启动文件的那一页](../../05-boot-and-clock/01-from-reset-to-main/03-read-the-startup-file)把两个循环的汇编号过了。咱们给新段定制的符号 `_sramfunc` 和 `_eramfunc`，启动文件压根就不认识咱们的两个符号。

不信的话，编出来看符号表就露馅了。`.ramfunc` 的 VMA 从 0x2000000c 起，恰好是 `_edata` 的值，也就是启动搬运循环的终点，循环走到 `_edata` 就停了，一个字节都不会多搬的。所以咱们在 `main` 开头自己加一个搬运函数，写法跟启动文件的循环同构，源头的地址从 `_siramfunc` 读，目的地定在 `_sramfunc` 到 `_eramfunc` 之间：

```c
extern uint32_t _siramfunc, _sramfunc, _eramfunc;

static void copy_ramfunc(void) {
  uint32_t *src = &_siramfunc;
  uint32_t *dst = &_sramfunc;
  while (dst < &_eramfunc) {
    *dst++ = *src++;
  }
}

int main() {
  HAL_Init();
  SystemClock_Config();

  /* 声明两个 volatile 只是为了不让 --gc-sections 把演示函数收走 */
  volatile uint32_t sink = 0;
  volatile uint32_t n = 16;

  copy_ramfunc();
  ramfunc(&sink, n);

  /* 后面照旧是点灯和 HAL_Delay 的循环 */
```

咱们排一下，顺序是不能反的：`copy_ramfunc()` 必须排在第一次调用 `ramfunc` 的前面，反了的话，CPU 会跳进一块没人搬过内容的 SRAM 里去执行，指令是什么全看上电的残留。

::: warning
凡是搬去 SRAM 里执行的代码，咱们得等复制完成了才能调用。中断服务函数也要搬的时候更得留神，搬运的代码要在中断源开起来之前跑完，不然中断一来就跳进未搬运的 SRAM。
:::

## 编出来，把地址一个个验给您看

三处改动齐了（函数加属性、脚本添段、main 里搬运并调用），咱们在电脑上真编一遍：

```bash
cmake -S 0_template -B build && cmake --build build -j4
```

```output
Generating STM32F1.bin
   text	   data	    bss	    dec	    hex	filename
   3124	     12	      4	   3140	    c44	/home/charliechen/ST-forge/.dsh/rewrite/scratch/01-run-from-ram/build/STM32F1.elf
[100%] Built target STM32F1.elf
```

咱们头一眼看的是段头表，`readelf -S` 列出每个输出段的地址，咱们挑要紧的几行贴出来：

```bash
arm-none-eabi-readelf -S build/STM32F1.elf | grep -E "Nr|isr_vector|\.text|\.data|\.ramfunc|\.bss"
```

```output
  [Nr] Name              Type            Addr     Off    Size   ES Flg Lk Inf Al
  [ 1] .isr_vector       PROGBITS        08000000 001000 00010c 00   A  0   0  1
  [ 2] .text             PROGBITS        08000110 001110 000b14 00  AX  0   0  8
  [ 3] .data             PROGBITS        20000000 002000 00000c 00  WA  0   0  4
  [ 4] .ramfunc          PROGBITS        2000000c 00200c 000014 00  AX  0   0  4
  [ 5] .bss              NOBITS          20000020 002020 000004 00  WA  0   0  4
```

`.ramfunc` 这一行的 Addr 是 0x2000000c，SRAM 那一侧的门牌。Flg 列的 `AX` 值得多看一眼：A 代表 alloc（运行时要占的内存），X 代表 executable（可以执行的代码），`.text` 拿的也是 alloc 和 executable 两个字母，而 `.data` 只有 WA 而没有 X。段头表里的一个段只报一个地址，报的那个地址是 VMA。LMA 的位置要去程序头表里找，咱们在 `readelf -l` 的输出里找它，那里的名字是 PhysAddr：

```bash
arm-none-eabi-readelf -l build/STM32F1.elf
```

```output
Elf file type is EXEC (Executable file)
Entry point 0x800020d
There are 2 program headers, starting at offset 52

Program Headers:
  Type           Offset   VirtAddr   PhysAddr   FileSiz MemSiz  Flg Align
  LOAD           0x001000 0x08000000 0x08000000 0x00c24 0x00c24 R E 0x1000
  LOAD           0x002000 0x20000000 0x08000c24 0x00020 0x00024 RWE 0x1000

 Section to Segment mapping:
  Segment Sections...
   00     .isr_vector .text
   01     .data .ramfunc .bss
```

咱们看第二个 LOAD 段，它把 `.data`、`.ramfunc` 和 `.bss` 圈在了一起。VirtAddr 0x20000000 是它们运行时住的地方，PhysAddr 0x08000c24 是它在 Flash 里的位置，烧写工具往那里写这段的内容。FileSiz 0x20 等于 `.data` 的 0xc 加 `.ramfunc` 的 0x14，就是启动代码和咱们的搬运要搬走的全部内容。符号表把两套地址的分工摆得更直白：

```bash
arm-none-eabi-nm build/STM32F1.elf | grep -E "ramfunc|sidata|sdata|edata" | sort
```

```output
08000bf8 t __ramfunc_veneer
08000c24 A _sidata
08000c30 A _siramfunc
20000000 D _sdata
2000000c D _edata
2000000c T _sramfunc
2000000c T ramfunc
20000020 T _eramfunc
```

`ramfunc` 的本尊在 0x2000000c，T 的意思是代码符号，地址落在 SRAM 的一侧。`_siramfunc` 的值是 0x08000c30，比 `_sidata` 的 0x08000c24 大 12 字节，正好是 `.data` 在 Flash 里占的大小，说明咱们新段的 LMA 乖乖排在了 `.data` 后面。咱们再用反汇编看一眼函数的真身：

```bash
arm-none-eabi-objdump -d --disassemble=ramfunc build/STM32F1.elf
```

```output
build/STM32F1.elf:     file format elf32-littlearm


Disassembly of section .text:

Disassembly of section .ramfunc:

2000000c <ramfunc>:
2000000c:	b131      	cbz	r1, 2000001c <ramfunc+0x10>
2000000e:	2300      	movs	r3, #0
20000010:	6802      	ldr	r2, [r0, #0]
20000012:	441a      	add	r2, r3
20000014:	3301      	adds	r3, #1
20000016:	4299      	cmp	r1, r3
20000018:	6002      	str	r2, [r0, #0]
2000001a:	d1f9      	bne.n	20000010 <ramfunc+0x4>
2000001c:	4770      	bx	lr
```

函数体一条条排在 0x2000000c 往上的地址上，链接器的落点没有含糊。咱们最后看 `main` 里那一跳，那里还藏着咱们没预告过的东西：

```bash
arm-none-eabi-objdump -d --disassemble=main build/STM32F1.elf | grep -E "800014[0448]|memcpy"
```

```output
 800012c:	d208      	bcs.n	8000140 <main+0x30>
 800013c:	f000 fd4c 	bl	8000bd8 <memcpy>
 8000140:	9902      	ldr	r1, [sp, #8]
 8000144:	f000 fd58 	bl	8000bf8 <__ramfunc_veneer>
 8000148:	f44f 5b00 	mov.w	fp, #8192	@ 0x2000
```

咱们写的 `copy_ramfunc` 循环被链接期优化换成了对 `memcpy` 的一次调用，因为符号的地址在链接之后都是常数了，起止差的字节数，优化器是算得出来的，效果跟手写的搬运循环一样。而调用 `ramfunc` 的 `bl` 没有直接跳到 0x2000000c，它跳进了 `__ramfunc_veneer`。原因在 Armv7-M 架构手册的指令集摘要表里写着，`BL` 的分支范围是正负 16 MB<RefLink id="7" preview="ARM DDI 0403E.e, A4.1 节指令集摘要表中 BL 的分支范围" />，从 Flash 的 0x08000000 一侧够不着 SRAM 的 0x20000000，链接器只好垫了一小块跳板，咱们把它也翻出来：

```bash
arm-none-eabi-objdump -d --disassemble=__ramfunc_veneer build/STM32F1.elf
```

```output
build/STM32F1.elf:     file format elf32-littlearm


Disassembly of section .text:

08000bf8 <__ramfunc_veneer>:
 8000bf8:	f85f f000 	ldr.w	pc, [pc]	@ 8000bfc <__ramfunc_veneer+0x4>
 8000bfc:	2000000d 	.word	0x2000000d
Disassembly of section .ramfunc:
```

咱们把跳板的指令逐条念出来。头一条 `ldr.w pc, [pc]` 装进程序计数器的，是紧跟着的 0x2000000d。最低位的 1 是 Thumb 状态位，内核跳转的时候把它剥下来，真正落进的地址是 0x2000000c，咱们的函数就在那儿等着。链接器垫跳板的事情，它自己是不吭声的，咱们是在反汇编里逮到的，您以后看到名字里带 `veneer` 的符号，就明白是链接器在替够不着的长距离跳转搭桥。

咱们把这一整条链画在一张图里收拢：

```mermaid
flowchart LR
    subgraph Flash["Flash（LMA：烧写时内容写在这）"]
        L[".ramfunc 的内容 @ 0x08000c30"]
        V["__ramfunc_veneer @ 0x08000bf8"]
    end
    subgraph SRAM["SRAM（VMA：运行时住在这）"]
        F["ramfunc @ 0x2000000c"]
    end
    L -->|"main 里的 memcpy 搬运"| F
    M["main @ 0x08000110"] -->|"bl"| V
    V -->|"ldr.w pc = 0x2000000d"| F
    F -.->|"取指走 System 口，得跟外设和 DMA 排队"| S["总线矩阵的 System 从口"]
```

## 慢多少，留个实验

机制验完了，总线矩阵的页面悬着的债还没还清：SRAM 的取指挤 System 口，实际慢多少？这一问得拿板上才有的周期计数器来量，咱们把 `ramfunc` 放 Flash 和放 SRAM 各跑一轮，数两种放法的拍数。量拍数用的 DWT 周期计数器，咱们在调试那一章的[DWT 周期计数与实测节拍](../../07-debug/02-halt-breakpoints-watchpoints/04-cycle-counter)里讲开关在哪、计数器在哪。数拍数的时候咱们就照那一页讲的办法量，量完咱们把结果抄回这个槽位，预期和依据咱们已经在这儿留好了。

::: details 实验记录（待补）
验证层：真板（咱们手里的开发板，用调试器读寄存器的读数就行）。
要观察什么：咱们用 DWT 周期计数器（调试系统那一章会讲）量拍数，同一个函数放 Flash 和放 SRAM 的时候，咱们各让它跑一轮。
预期现象：咱们按总线矩阵页面的推法，SRAM 的取指要跟外设和 DMA 排队，放 SRAM 的拍数应该不少于放 Flash 的，差多少要看了实测才知道。
手册依据：RM0008 Rev 21 的总线矩阵一节给的主从连接表，加上 PM0075 Rev 2 的说明。PM0075 的 2.3.3 节说的就是 Flash 编程期间 CPU 会停等。
记录：待填的模板，咱们还没在开发板上验证过。
:::

<ReferenceCard>
  <ReferenceItem
    id="1"
    author="STMicroelectronics"
    title="RM0008: STM32F101xx, STM32F102xx, STM32F103xx, STM32F105xx and STM32F107xx Reference Manual"
    publisher="ST"
    year="2021"
    chapter="Reading the Flash memory（Flash 读出与等待数的配置说明）"
  />
  <ReferenceItem
    id="2"
    author="STMicroelectronics"
    title="PM0075: STM32F10xxx Flash programming manual"
    publisher="ST"
    year="2011"
    chapter="2.3.3 Main Flash memory programming"
  />
  <ReferenceItem
    id="3"
    author="GNU Project"
    title="GNU ld manual（本机 binutils 2.47 随附的 info 手册）"
    publisher="Free Software Foundation"
    chapter="Basic Script Concepts"
  />
  <ReferenceItem
    id="4"
    author="GNU Project"
    title="GNU ld manual（本机 binutils 2.47 随附的 info 手册）"
    publisher="Free Software Foundation"
    chapter="Output Section LMA"
  />
  <ReferenceItem
    id="5"
    author="GNU Project"
    title="GCC 16.2.0 manual（本机 arm-none-eabi-gcc 16.2.0 随附的 info 手册）"
    publisher="Free Software Foundation"
    chapter="Common Attributes, section (SECTION-NAME)"
  />
  <ReferenceItem
    id="6"
    author="GNU Project"
    title="GNU ld manual（本机 binutils 2.47 随附的 info 手册）"
    publisher="Free Software Foundation"
    chapter="Builtin Functions"
  />
  <ReferenceItem
    id="7"
    author="Arm Limited"
    title="Armv7-M Architecture Reference Manual"
    publisher="Arm"
    year="2014"
    chapter="A4.1 指令集摘要表（BL 的分支范围）"
  />
</ReferenceCard>
