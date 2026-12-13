---
title: 变量的初值从哪来
description: 咱们跟着上一页留下的搬运与清零循环，看有初值的全局变量怎么躺在 Flash 里再搬进 RAM，没初值的为什么得清零，const 又为什么不用搬。
chapter: 5
order: 4
tags:
  - blue-pill
  - cortex-m3
  - boot
difficulty: intermediate
---

# 变量的初值从哪来

咱们在[上一页逐行读启动文件](./03-read-the-startup-file)的时候，把启动文件读到了最后，剩下搬运与清零的两个循环。搬了什么，清了什么，上一页只讲到代码的层面，所以这一页咱们接着回答您可能早就想问的问题。您在 C 里写下 `uint32_t magic = 0x12345678`，您写下的这个数到底存在哪，又是谁在 main 之前把这个数放进变量里的？不给初值的数组，凭什么上电之后读出来的就是零？const 常量看起来从头到尾没被搬过，其中的原因又是什么？咱们不空讲，把黄金模板复制了一份，加上咱们要的三种变量，在电脑上真编译了一遍，用 readelf、objdump 和 nm 把每个地址翻给您看。

## 三种变量，三种去处

咱们动手的头一件事，是在复制出来的模板里加三个变量。为了不让链接器的 `--gc-sections` 把没人用的变量当垃圾收走，咱们给前两个声明加了 volatile，const 那个咱们写成 `const volatile`，又让 main 把它们读了一遍。改动就这么多：

```c
#include <stdint.h>

uint32_t volatile magic = 0x12345678;   /* 有初值的全局变量 */
uint32_t volatile zeroed[4];            /* 不给初值的数组 */
uint32_t const volatile ro_magic = 0xCAFEBABE;   /* const 常量 */

int main() {
  if (magic == 0x12345678) { zeroed[0] = ro_magic; }
  /* 后面照旧是 HAL_Init、时钟配置和 blink */
```

咱们写的 C 代码按初值把全局变量分进三个段，段（section）就是链接器打包代码和数据用的格子。编译器写目标文件时用的名字是 `.data`、`.bss` 和 `.rodata`，链接脚本再决定每个格子最终的落点。咱们复制完模板，就在咱们自己的 scratch 目录里编译：

```bash
cd .dsh/rewrite/scratch/04-initial-values-of-variables
cmake -S . -B build -DCMAKE_BUILD_TYPE=RelWithDebInfo
cmake --build build -j4
```

```output
[100%] Linking C executable STM32F1.elf
Generating STM32F1.bin
   text	   data	    bss	    dec	    hex	filename
   3048	     16	     20	   3084	    c0c	/home/charliechen/ST-forge/.dsh/rewrite/scratch/04-initial-values-of-variables/build/STM32F1.elf
```

size 报出来的 data 是 16 字节、bss 是 20 字节，咱们加的三个变量已经落了座。下面咱们一个个地址去认。

## .data 有两个地址

看地址之前，咱们得认识一个概念，它是后面所有讨论的地基。链接器手册告诉咱们，每个可分配的输出段有两个地址，头一个的名字叫 VMA（virtual memory address），意思是程序运行时段所在的地址，另一个的名字叫 LMA（load memory address），意思是段被装载到的地址。手册举的例子跟咱们手里的机器情形一模一样：数据段是装在 ROM 里的，程序启动的时候再复制进 RAM，这时 ROM 地址就是 LMA 了，RAM 地址对应的则是 VMA<RefLink id="1" preview="GNU ld 手册 Basic Script Concepts 一节对 VMA 与 LMA 的定义" />。咱们这块板子上扮演 ROM 的是 Flash。

两个地址是谁规定的？规定者就是链接脚本。咱们在[黄金模板的链接脚本那一页](../../00-foundations/05-golden-template/03-linker-script)认过整个脚本，现在只看它给 `.data` 的安排：

```ld
_sidata = LOADADDR(.data);
.data :
  {
    _sdata = .;
    *(.data*)
    _edata = .;
  } >RAM AT >FLASH
```

后面那个 `>RAM` 给的是 VMA，末尾的 `AT >FLASH` 给的是 LMA。ld 手册对 `AT>` 的原文说法是，它拿一个内存区的名字做参数，段的加载地址就设成那个区里下一个空闲地址，再按段的对齐要求对齐<RefLink id="2" preview="GNU ld 手册 Output Section LMA 一节对 AT 关键字的说明" />。所以 Flash 里 `.data` 的 LMA 自动排在代码后面，RAM 里的 VMA 则从头 0x20000000 排起。脚本开头那一行 `_sidata = LOADADDR(.data)` 是咱们上一页见过的三个符号之一，ld 手册说 LOADADDR(SECTION) 返回指定段的绝对 LMA<RefLink id="3" preview="GNU ld 手册 Builtin Functions 一节对 LOADADDR 的说明" />，于是 `_sidata` 里存的就是 `.data` 在 Flash 里的地址，启动文件待会儿就靠它知道初值是从哪搬来的。

咱们拿 objdump -h 把两个地址打印出来对一眼：

```bash
cd .dsh/rewrite/scratch/04-initial-values-of-variables
arm-none-eabi-objdump -h build/STM32F1.elf
```

```output
Idx Name          Size      VMA       LMA       File off  Algn
  0 .isr_vector   0000010c  08000000  08000000  00001000  2**0
                  CONTENTS, ALLOC, LOAD, READONLY, DATA
  1 .text         00000adc  0800010c  0800010c  0000110c  2**2
                  CONTENTS, ALLOC, LOAD, READONLY, CODE
  2 .data         00000010  20000000  08000be8  00002000  2**2
                  CONTENTS, ALLOC, LOAD, DATA
  3 .bss          00000014  20000010  08000bf8  00002010  2**2
                  ALLOC
```

`.data` 这一行就是前面那套说法的实物，咱们逐项读给您听。VMA 0x20000000 落在咱们约定的 RAM 里，LMA 0x08000be8 落在咱们这块板的 Flash 里，位置紧跟在 `.text` 的后面。您自己加一下也能对上，`.text` 从 0x0800010c 起、长了 0xadc，加出来的正好是 0x08000be8。`AT >FLASH` 没费咱们一句话，链接器自己把 LMA 排好了。

objdump -h 咱们已经用过了，现在咱们再拿 readelf -S 独立核一遍。它打出来的 Section Headers 表里只给一个 Addr 列，咱们知道这个列给的是 VMA，LMA 是不在表里的，所以咱们拿它对 VMA 这一侧，顺带还能看到每个段的类型：

```bash
cd .dsh/rewrite/scratch/04-initial-values-of-variables
arm-none-eabi-readelf -S build/STM32F1.elf | sed -n '4,9p'
```

```output
  [Nr] Name              Type            Addr     Off    Size   ES Flg Lk Inf Al
  [ 0]                   NULL            00000000 000000 000000 00      0   0  0
  [ 1] .isr_vector       PROGBITS        08000000 001000 00010c 00   A  0   0  1
  [ 2] .text             PROGBITS        0800010c 00110c 000adc 00  AX  0   0  4
  [ 3] .data             PROGBITS        20000000 002000 000010 00  WA  0   0  4
  [ 4] .bss              NOBITS          20000010 002010 000014 00  WA  0   0  4
```

咱们对一眼，`.data` 的 Addr 是 0x20000000，跟 objdump -h 的 VMA 列对上了。`.bss` 的类型写着 NOBITS，咱们提前交代一句，它说的是这个段在 ELF 文件里不带内容，后面讲清零的时候咱们还要用到它。

## 初值躺在 Flash 的哪个地址

段有了地址，那 0x12345678 的本体在哪？咱们把 `.data` 段的内容按字节 dump 出来：

```bash
cd .dsh/rewrite/scratch/04-initial-values-of-variables
arm-none-eabi-objdump -s -j .data build/STM32F1.elf
```

```output
Contents of section .data:
 20000000 78563412 00127a00 01000000 10000000  xV4...z.........
```

从 LMA 0x08000be8 起的头四个字节是 `78 56 34 12`，咱们按小端拼回去，拼出来的正是 0x12345678，您的初值就放在 Flash 从 0x08000be8 起的 4 个字节里，等着上一页读过的启动代码来搬。后面十二个字节是模板自带的，咱们也认给您看：0x007A1200 换算过来是 8000000，它是 `system_stm32f1xx.c` 里 `uint32_t SystemCoreClock = 8000000` 的初值。两个 1 和 16 分别是 HAL 里 `uwTickFreq = HAL_TICK_FREQ_DEFAULT` 与 `uwTickPrio = (1UL << __NVIC_PRIO_BITS)` 的初值。咱们一行 HAL 都没写过，`.data` 段也天生带着要搬的 12 字节，所以咱们上一页说搬运循环不是摆设，说的就是它。

## 谁把初值搬进 RAM

搬初值的工人就是上一页读过的 Reset_Handler，咱们把它的反汇编请出来对照：

```bash
cd .dsh/rewrite/scratch/04-initial-values-of-variables
arm-none-eabi-objdump -d --disassemble=Reset_Handler build/STM32F1.elf
```

```output

build/STM32F1.elf:     file format elf32-littlearm


Disassembly of section .text:

080001f4 <Reset_Handler>:
 80001f4:	f7ff fffc 	bl	80001f0 <SystemInit>
 80001f8:	480b      	ldr	r0, [pc, #44]	@ (8000228 <LoopFillZerobss+0xe>)
 80001fa:	490c      	ldr	r1, [pc, #48]	@ (800022c <LoopFillZerobss+0x12>)
 80001fc:	4a0c      	ldr	r2, [pc, #48]	@ (8000230 <LoopFillZerobss+0x16>)
 80001fe:	2300      	movs	r3, #0
 8000200:	e002      	b.n	8000208 <LoopCopyDataInit>

08000202 <CopyDataInit>:
 8000202:	58d4      	ldr	r4, [r2, r3]
 8000204:	50c4      	str	r4, [r0, r3]
 8000206:	3304      	adds	r3, #4

08000208 <LoopCopyDataInit>:
 8000208:	18c4      	adds	r4, r0, r3
 800020a:	428c      	cmp	r4, r1
 800020c:	d3f9      	bcc.n	8000202 <CopyDataInit>
 800020e:	4a09      	ldr	r2, [pc, #36]	@ (8000234 <LoopFillZerobss+0x1a>)
 8000210:	4c09      	ldr	r4, [pc, #36]	@ (8000238 <LoopFillZerobss+0x1e>)
 8000212:	2300      	movs	r3, #0
 8000214:	e001      	b.n	800021a <LoopFillZerobss>

08000216 <FillZerobss>:
 8000216:	6013      	str	r3, [r2, #0]
 8000218:	3204      	adds	r2, #4

0800021a <LoopFillZerobss>:
 800021a:	42a2      	cmp	r2, r4
 800021c:	d3fb      	bcc.n	8000216 <FillZerobss>
 800021e:	f000 fcab 	bl	8000b78 <__libc_init_array>
 8000222:	f7ff ff73 	bl	800010c <main>
 8000226:	4770      	bx	lr
```

反汇编咱们从头到尾贴全了，您能看到搬运循环跑完之后它去了哪。三条 ldr 从 literal pool 里把三个符号取进了寄存器，literal pool 是指令后面集中放常量的池子。池子的起点在 0x08000228，咱们把那里几个字的字节也翻出来：

```bash
cd .dsh/rewrite/scratch/04-initial-values-of-variables
arm-none-eabi-objdump -s -j .text build/STM32F1.elf | sed -n '22,23p'
```

```output
 800021c fbd300f0 abfcfff7 73ff7047 00000020  ........s.pG...
 800022c 10000020 e80b0008 10000020 24000020  ... ....... $..
```

咱们按小端拼回去给您对号。r0 取的字在地址 0x08000228，落在 `800021c` 那一行的行尾，咱们把行尾的四个字节 `00000020` 按小端拼回去，得到的是 0x20000000，对应的符号是 `_sdata`，管的是搬去哪。r1 装的 0x20000010 对应 `_edata`，管的是搬到哪算完。r2 装的 0x08000be8 对应 `_sidata`，管的是从哪搬。三个符号全是链接脚本定好的。循环体里的 ldr 从 Flash 读一个字，str 把读到的字写进 RAM，指针加了 4 之后继续下一轮，直到 r0 加上偏移够到 `_edata` 的位置为止。您写下的 `magic = 0x12345678`，就是被这几条指令在 main 之前变成了现实。搬运发生的位置咱们用一张图收拢：

```mermaid
flowchart LR
    A["Flash 0x08000be8<br/>78 56 34 12"] -->|"CopyDataInit<br/>ldr + str，逐字搬"| B["RAM 0x20000000<br/>magic = 0x12345678"]
    C["启动代码<br/>str r3(0) 写零"] -->|"FillZerobss<br/>逐字清零"| D["RAM 0x20000010<br/>zeroed[4] 全零"]
    E["Flash 0x08000bc0<br/>CA FE BA BE"] -.->|"谁也不搬<br/>代码直接来读"| E
```

## 没初值的那部分为什么是零

咱们让 `zeroed[4]` 的十六个字节跟 magic 排在一起看：

```bash
cd .dsh/rewrite/scratch/04-initial-values-of-variables
arm-none-eabi-nm build/STM32F1.elf | grep -i 'magic\|zeroed'
```

```output
20000000 D magic
08000bc0 T ro_magic
20000010 B zeroed
```

nm 输出行首的字母是符号类型，咱们也交代清楚：D 的意思是已初始化数据（.data），B 的意思是 bss（.bss），T 的意思是代码段（.text）。C 语言的规则是静态存储期的变量不给初值就给零值，所以您没写的四个零，是语言欠您、启动代码替您补上的。补的手法一点玄乎都没有，就是上一页读过的 FillZerobss，它用 movs 造出了一个零，再用 str 把零一个字一个字写进 `_sbss` 到 `_ebss` 的区间里。就是咱们上面贴过的反汇编里 `08000216 <FillZerobss>` 底下的两条指令，`str r3, [r2, #0]` 替咱们写零，`adds r2, #4` 替您把指针挪到下一个字。

为什么这十六个字节不用存在 Flash 里？咱们给您算清楚其中的开销，因为需要零的时候写零就行，一个字节的 Flash 都不花。objdump -h 的输出里，`.bss` 的行尾标志把这一点露出来了：它的标志列表只有 ALLOC，却偏偏没有 CONTENTS，意思是它占了地址和 RAM，但 ELF 文件里偏偏没有任何内容跟着它<RefLink id="4" preview="GNU ld 手册嵌入式示例对 .bss 是零初始化数据的说明" />。前面 readelf 报给咱们的 NOBITS 类型，说的就是同一件事。咱们拿 `.data` 的标志一比，谁带着货、谁只占座就一目了然了。

那不清零行不行？答案是不行的，因为 SRAM 掉了电，内容就保不住了，理由要从 RAM 这边找了。重新上电的时候每个单元是什么值，手册没有给过任何的保证。RM0008 的 SRAM 一节只交代了容量、访问宽度，还有起始地址 0x20000000<RefLink id="5" preview="RM0008 Rev 21 3.3.1 节 Embedded SRAM" />。要是咱们跳过清零，您的 `zeroed` 里就是上电残留的未知值，C 承诺的零就落空了。清零循环花不了几个周期（写到 `_ebss` 为止），换来的是从 main 开始，C 承诺的零在每个无初值变量里等着您。

::: details 实验记录（待补）
验证层：真板（咱们手里的开发板，用调试器读内存的读数就行）。
要观察什么：咱们在 Reset_Handler 里搬运循环之前停一次，FillZerobss 之后咱们再停一次，读 0x20000000 处的 magic，还有 0x20000010 处的 zeroed。
预期现象：搬运循环还没跑的时候，咱们读到的 magic 是上电残留的未知值，多按几次复位说不定还会变的。搬运之后它读出来的是 0x12345678，zeroed 那边清零前后读出来的都是零。
手册依据：RM0008 的 3.3.1 节只给了 SRAM 的地址和容量，而没给上电内容任何承诺。搬运与清零的依据是启动文件源码和本页的反汇编。
记录：待填的模板，咱们还没在开发板上验证过。
:::

## const 为什么不用搬

`ro_magic` 的地址 0x08000bc0 在 Flash 里，nm 还给它标了 T（代码段），咱们看到它压根没进 `.data`。咱们翻链接脚本找原因：`.text` 的输出段里写着 `*(.rodata*)`，整个段的 `>FLASH` 只给了一个地址，所以 VMA 和 LMA 都是 Flash 里的同一个位置，`.rodata` 的货已经包含在 `.text` 的 0xadc 个字节里了。咱们拿 `_sidata` 再核一遍，`.data` 的 LMA 0x08000be8 紧跟在 `.text` 结尾，两头是能对上的。

咱们把那个地址的字节翻出来验一眼：

```bash
cd .dsh/rewrite/scratch/04-initial-values-of-variables
arm-none-eabi-objdump -s -j .text build/STM32F1.elf | grep 8000bbc
```

```output
 8000bbc e80b0008 bebafeca 00000000 00000000  ................
```

0x08000bc0 处的四个字节是 `be ba fe ca`，咱们按小端拼回去，拼出来的数分毫不差。它们从烧录的那天起就住在 Flash 里，代码读它的时候直接来读就是了，搬是不用搬的，改写它的必要也没有。您从这里能看到 const 的硬件红利：不需要可写的变量就可以一直住在 Flash 里，一个字节的 RAM 都不占。咱们这块板子的 RAM 只有 20 KB，常量表、字符串字面量、查找表这类只读数据咱们都让它们留在 Flash 里，省下来的都是真金白银。

::: warning
红利有它的前提，编译器得真的知道它只读。您要是把 const 变量的地址转成普通指针再写它，编译器该怎么报就给您怎么报。Flash 也不是您想改就能改的，改它要走解锁、擦除、编程的一整套流程，那是后面 Flash 章节的事。
:::

## 全程收拢

从您敲下一行 `uint32_t magic = 0x12345678` 到 main 里读它，这一路上的每一步，前面都贴过对应的命令和输出，咱们按顺序把它们串起来对一遍。编译器把初值写进目标文件的 `.data` 段，链接脚本给它定了 VMA 在 RAM、LMA 在 Flash，LOADADDR 又把 Flash 地址存进了 `_sidata`。上电了之后，Reset_Handler 的 CopyDataInit 按咱们刚认过的三个符号，把初值逐字搬进了 RAM。不给初值的变量编进 `.bss`，只占 RAM 而不占 Flash，FillZerobss 把零替您补上。const 的值并进 `.text` 住在 Flash，谁要用就直接来读了。下一页咱们接着看 [SystemInit 做了什么](./05-systeminit)，看它上电干的头一件事是什么。

<ReferenceCard>
  <ReferenceItem
    id="1"
    author="Free Software Foundation"
    title="GNU ld manual (Using LD)"
    publisher="FSF"
    chapter="Basic Script Concepts"
    quotes="Every loadable or allocatable output section has two addresses. The first is the “VMA”, or virtual memory address. This is the address the section will have when the output file is run. The second is the “LMA”, or load memory address. This is the address at which the section will be loaded. || An example of when they might be different is when a data section is loaded into ROM, and then copied into RAM when the program starts up (this technique is often used to initialize global variables in a ROM based system). In this case the ROM address would be the LMA, and the RAM address would be the VMA."
  />
  <ReferenceItem
    id="2"
    author="Free Software Foundation"
    title="GNU ld manual (Using LD)"
    publisher="FSF"
    chapter="Output Section LMA"
    quotes="The ‘AT>’ keyword takes the name of a memory region as an argument. The load address of the section is set to the next free address in the region, aligned to the section's alignment requirements."
  />
  <ReferenceItem
    id="3"
    author="Free Software Foundation"
    title="GNU ld manual (Using LD)"
    publisher="FSF"
    chapter="Builtin Functions"
    quotes="‘LOADADDR(SECTION)’ Return the absolute LMA of the named SECTION."
  />
  <ReferenceItem
    id="4"
    author="Free Software Foundation"
    title="GNU ld manual (Using LD)"
    publisher="FSF"
    chapter="Basic Script Concepts 后的嵌入式示例"
    quotes="‘.data’ read-write initialized data; ‘.bss’ read-write zero initialized data."
  />
  <ReferenceItem
    id="5"
    author="STMicroelectronics"
    title="RM0008: STM32F101xx, STM32F102xx, STM32F103xx, STM32F105xx, and STM32F107xx reference manual"
    publisher="ST"
    year="2018"
    chapter="3.3.1"
    quotes="The STM32F10xxx features up to 96 Kbytes of static SRAM. It can be accessed as bytes, half-words (16 bits) or full words (32 bits). The SRAM start address is 0x2000 0000."
  />
</ReferenceCard>
