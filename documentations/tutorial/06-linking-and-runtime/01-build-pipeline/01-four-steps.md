---
title: 从 C 到 ELF 的四步
description: 一句 gcc 命令的背后，源码要经过预处理、编译、汇编、链接四道工序。咱们在电脑上把每道工序停下来跑一遍，用 file、readelf、objdump 和 size 查看中间产物，再看黄金模板的 CMakeLists 怎么把四步串成一条命令。
chapter: 6
order: 1
tags:
  - toolchain
  - build
difficulty: intermediate
---

# 从 C 到 ELF 的四步

咱们在[启动与时钟一站](../../05-boot-and-clock/01-from-reset-to-main/03-read-the-startup-file)追的是固件进了芯片以后的事，从复位一路走到了 `main`。这一页咱们往回退一步，回到敲下 `cmake` 和 `make` 的那一刻。`make` 展开出来的其实是一句 `arm-none-eabi-gcc`，它看上去一口气就把 `blink.c` 变成了能烧的 `STM32F1.elf`。咱们在这一页把这口气分成四段，看看每道工序的手里留下的是什么文件。

答案其实就写在 GCC 自己的手册里。手册《Invoking GCC》一章的 Overall Options 条目开头是这么交代的：“Compilation can involve up to four stages: preprocessing, compilation proper, assembly and linking, always in that order.”，意思是编译最多分了四个阶段：预处理、编译本体、汇编、链接，而且顺序永远不变。咱们给整条流水线画一张图，咱们在每个阶段上设一个停机点，您让 gcc 停在哪一段，手里留下的就是哪种文件：

```mermaid
flowchart LR
    A["blink.c<br/>C 源码"] -->|"预处理 -E"| B["blink.i<br/>展开完的 C 源码"]
    B -->|"编译 -S"| C["blink.s<br/>汇编代码"]
    C -->|"汇编 -c"| D["blink.o<br/>目标文件（ELF 可重定位）"]
    D -->|"链接"| E["blink.elf<br/>可执行 ELF"]
```

gcc 平时是四步一口气跑完的，中间产物用完就删了。咱们要看清每一步，就得用 `-E`、`-S`、`-c` 让它停在指定的工序上，下面的每一站咱们把手册的说法和真跑的输出对上。

咱们的试验代码就一个 14 行的 `blink.c`，下面贴的每条命令您都可以放进一个临时目录照着敲一遍，编译器是本机的 `arm-none-eabi-gcc`（GCC 16.2.0），输出应当是处处对得上的。

## 第一步，预处理：-E 停下来，产物是 .i

预处理管的是 `#` 开头的那批指令：`#include` 把头文件展开进源码，`#define` 把宏替换成它的值。C 的语法预处理还看不懂，它做的只是文本层面的替换。咱们要演示的源码就 14 行：

```c
#define BLINK_DELAY 1000

volatile unsigned int ticks = BLINK_DELAY;

void delay(unsigned int n) {
    while (n--) {
        __asm__("nop");
    }
}

int main(void) {
    delay(BLINK_DELAY);
    return 0;
}
```

咱们让 gcc 停在预处理之后，产物按惯例存成 `.i` 后缀的文件：

```bash
arm-none-eabi-gcc -mcpu=cortex-m3 -mthumb -E blink.c -o blink.i
wc -l blink.i
file blink.i
```

```output
18 blink.i
blink.i: C source, ASCII text
```

`file` 报回来的还是 C 源码，因为它本来就是源码的文本，只是宏没了而已。咱们打开 `blink.i` 看了一眼：`BLINK_DELAY` 的两处出现都被换成了 `1000`，这就是预处理干的活，整份文件比源码多出来的东西，咱们数了数就是开头这四行标记：

```c
# 0 "blink.c"
# 0 "<built-in>"
# 0 "<command-line>"
# 1 "blink.c"
```

开头的那几行 `# 1 "blink.c"` 是行号标记，编译器靠它们才能报得出错误的位置，咱们人读的时候直接忽略就行。手册对 `-E` 的说法是：停在预处理阶段，编译器本体不跑了。咱们在黄金模板里见到的 `-DUSE_HAL_DRIVER` 和 `-DSTM32F103xB` 两个宏也是在这一步生效的，[CMakeLists 那一页](../../00-foundations/05-golden-template/02-cmakelists)讲过它们是怎么替 HAL 选型号的。

## 第二步，编译：-S 停下来，产物是 .s

第二道工序做的是把 C 翻译成汇编，咱们关心的优化、寄存器分配、指令选择都在这一步定了下来。咱们接着跑：

```bash
arm-none-eabi-gcc -mcpu=cortex-m3 -mthumb -O2 -S blink.c -o blink.s
file blink.s
```

```output
blink.s: assembler source, ASCII text
```

`blink.s` 全文挺长的，咱们捡关键的三段来看：文件头、`main`、还有数据。文件头的几行在最前面，咱们把它读出来：

```asm
	.cpu cortex-m3
	.arch armv7-m
	.fpu softvfp
```

文件头头一句就报了户口：目标内核是 cortex-m3，架构写的也是 armv7-m。咱们在命令行里给的 `-mcpu=cortex-m3`，被写进了汇编文件的开头，后面的汇编器照着它选指令。这几行后面还垫着一排给 ELF 补 ABI 属性用的 `.eabi_attribute`，咱们接着往下数几行，就数到 `.file "blink.c"` 和第一个 `.text` 了。

```asm
	.section	.text.startup,"ax",%progbits
	.align	1
	.p2align 2,,3
	.global	main
	.syntax unified
	.thumb
	.thumb_func
	.type	main, %function
main:
	@ args = 0, pretend = 0, frame = 0
	@ frame_needed = 0, uses_anonymous_args = 0
	@ link register save eliminated.
	mov	r0, #1000
.L10:
	.syntax unified
@ 7 "blink.c" 1
	nop
@ 0 "" 2
	.thumb
	.syntax unified
	subs	r0, r0, #1
	bne	.L10
	bx	lr
	.size	main, .-main
```

咱们写的 `while (n--) { nop; }` 在这里成了 `mov r0, #1000` 加一段减一的循环，这是 `-O2` 干的活：循环变量直接进了寄存器，`main` 连自己的栈帧都没留，头上的三行 `@` 注释就是汇编器替咱们记下的这件事。`.thumb_func` 这一行咱们在自己的 `blink.s` 里就见过，汇编器见了它就按 Thumb 函数处理，跳进来时地址的最低位必须是 1，不然就是 hardfault 了。地址末位跟 Thumb 状态的这层关系，咱们在[复位时内核寄存器怎么定值的那一页](../../05-boot-and-clock/01-from-reset-to-main/01-what-reset-sets)见过，向量表第二个词末位的那个 1，就是剥下来置进 T 位的。`nop` 前后夹着的几行 `@ 7 "blink.c"` 和 `.syntax unified`，是内联汇编插进去的行号标记，咱们读的时候当注释略过就行。

```asm
	.global	ticks
	.data
	.align	2
	.type	ticks, %object
	.size	ticks, 4
ticks:
	.word	1000
```

全局变量 `ticks` 被安排进了 `.data` 节，占的是 4 个字节，初值是写死的 1000。咱们在这里已经能看到“节”的影子了，这些节到链接的时候怎么摆、摆到哪个地址，[下一页](./02-sections-and-symbols)会专门讲到的。

手册对 `-S` 的说法是：编译本体跑完就停了，汇编也不做了，产物是每个输入文件对应的汇编代码文件。咱们接着看第三步。

## 第三步，汇编：-c 停下来，产物是 .o

咱们看第三道工序，它是由汇编器 `as` 接手的，它把 `blink.s` 翻成了机器码，装进的是目标文件。目标文件已经是 ELF 格式了，只是里面的地址还没落定，所以咱们管它叫可重定位（relocatable，这些地址要等链接才填得实）：

```bash
arm-none-eabi-gcc -mcpu=cortex-m3 -mthumb -O2 -c blink.c -o blink.o
file blink.o
arm-none-eabi-size blink.o
```

```output
blink.o: ELF 32-bit LSB relocatable, ARM, EABI5 version 1 (SYSV), not stripped
   text	   data	    bss	    dec	    hex	filename
     24	      4	      0	     28	     1c	blink.o
```

`file` 这次报了 relocatable，`size` 告诉咱们这个目标文件里的代码段是 24 字节、数据段是 4 字节。手册对 `-c` 的说法是：编和汇都做了，链接是不做的，每个源文件各得一个自己的目标文件。

咱们拿 `readelf` 看看 `.o` 里已经有了哪些节：

```bash
arm-none-eabi-readelf -S blink.o
```

```output
There are 10 section headers, starting at offset 0x1f0:

Section Headers:
  [Nr] Name              Type            Addr     Off    Size   ES Flg Lk Inf Al
  [ 0]                   NULL            00000000 000000 000000 00      0   0  0
  [ 1] .text             PROGBITS        00000000 000034 00000c 00  AX  0   0  4
  [ 2] .data             PROGBITS        00000000 000040 000004 00  WA  0   0  4
  [ 3] .bss              NOBITS          00000000 000044 000000 00  WA  0   0  1
  [ 4] .text.startup     PROGBITS        00000000 000044 00000c 00  AX  0   0  4
  [ 5] .comment          PROGBITS        00000000 000050 00001f 01  MS  0   0  1
  [ 6] .ARM.attributes   ARM_ATTRIBUTES  00000000 00006f 00002d 00      0   0  1
  [ 7] .symtab           SYMTAB          00000000 00009c 0000e0 10      8  11  4
  [ 8] .strtab           STRTAB          00000000 00017c 000020 00      0   0  1
  [ 9] .shstrtab         STRTAB          00000000 00019c 000053 00      0   0  1
```

咱们没抄输出末尾那段 `Key to Flags`，因为它解释的 `W`、`A`、`X` 这些缩写字母，咱们这一页都用不到。

有两个地方值得您停一下。一是所有节的 `Addr` 都是 0，这就是可重定位的意思，住的地址还没分配下来。二是咱们在汇编里见过的 `.text`、`.text.startup`、`.data` 都原样搬了进来，`.text` 里的 12 个字节是 `delay` 的六条指令，`.text.startup` 里的 12 个字节是 `main` 的五条指令（`mov.w` 是 32 位的，所以五条占了 12 字节）。节里装的是什么、符号表怎么读，咱们下一页接着看。

## 第四步，链接：目标文件合成 .elf

链接器 `ld` 的手册在 Overview 一章是这么介绍它的：合并目标文件和库，搬移它们的数据，把跨文件的符号引用绑好，这通常是编译一个程序的最后一步。落到咱们手里，它干的就是给每个节分配真实的地址。

咱们给 `blink.o` 链出 ELF。链接脚本直接用黄金模板里的 `STM32F103C8TX_FLASH.ld`，它管着代码摆进 flash（起始地址 0x08000000）、变量摆进 SRAM：

```bash
arm-none-eabi-gcc -mcpu=cortex-m3 -mthumb -nostartfiles \
    -T STM32F103C8TX_FLASH.ld blink.o -o blink.elf
file blink.elf
arm-none-eabi-size blink.elf
```

链接的时候 stderr 里有这么一行警告，咱们原样贴出来：

```output
/usr/arm-none-eabi/bin/ld: warning: cannot find entry symbol Reset_Handler; defaulting to 08000000
blink.elf: ELF 32-bit LSB executable, ARM, EABI5 version 1 (SYSV), statically linked, not stripped
   text	   data	    bss	    dec	    hex	filename
     24	      4	      0	     28	     1c	blink.elf
```

ld 的警告本身就是个现成的教学内容。链接脚本里写了 `ENTRY(Reset_Handler)`，它指定的入口符号叫 `Reset_Handler`，可咱们的小程序里没有这个符号，ld 只好退回 flash 开头的 0x08000000 当入口。模板工程里这个符号是由启动文件提供的，启动文件把向量表和 `Reset_Handler` 都备齐了，`main` 才会被正常地叫起来，咱们在[讲启动文件的那一页](../../05-boot-and-clock/01-from-reset-to-main/03-read-the-startup-file)能看到这段活儿的完整拆解。

::: details 实验记录（待补）
验证层：真板（咱们手里的开发板，用调试器读 PC 的读数就行）。
要观察什么：咱们把 `blink.elf` 烧进板子，复位之后咱们按一下暂停，读 PC 停在哪个地址。
预期现象：咱们应当看到 PC 从 0x08000000 处的入口起步，然后咱们跟着它一路走进 `main`。理由是 PM0056 讲异常模型的时候说过，处理器复位之后重新执行的地址，是从向量表的复位项里取的。
手册依据：PM0056（STM32F10x Cortex-M3 编程手册）异常模型一节的复位条目，原文写的是 execution restarts from the address provided by the reset entry in the vector table，咱们翻手册翻到的就是这一句。
记录：待填的模板，这个只含两个函数的固件咱们还没烧到开发板上跑过。
:::

咱们再确认一下产物的身份：

```bash
arm-none-eabi-readelf -h blink.elf
```

```output
ELF Header:
  Magic:   7f 45 4c 46 01 01 01 00 00 00 00 00 00 00 00 00
  Class:                             ELF32
  Data:                              2's complement, little endian
  Version:                           1 (current)
  OS/ABI:                            UNIX - System V
  ABI Version:                       0
  Type:                              EXEC (Executable file)
  Machine:                           ARM
  Version:                           0x1
  Entry point address:               0x8000000
  Start of program headers:          52 (bytes into file)
  Start of section headers:          8752 (bytes into file)
  Flags:                             0x5000200, Version5 EABI, soft-float ABI
  Size of this header:               52 (bytes)
  Size of program headers:           32 (bytes)
  Number of program headers:         2
  Size of section headers:           40 (bytes)
  Number of section headers:         8
  Section header string table index: 7
```

真实输出到 `Size of this header` 之后还有这几行程序头和节头的大小、个数，都是 ELF 文件自己的布局参数，咱们这一页要看的入口地址在上面早就出现了，这些行就原样补全给您，省得您重跑时对不上行数。跟 `.o` 的节表对着看，变化就两处：Type 从 relocatable 换成了 EXEC，入口地址落到了 `0x8000000` 上。咱们再看反汇编，指令已经搬进了 flash 的地址，两个函数咱们一眼就能都认出来：

```bash
arm-none-eabi-objdump -d blink.elf
```

```output
blink.elf:     file format elf32-littlearm


Disassembly of section .text:

08000000 <delay>:
 8000000:	b118      	cbz	r0, 800000a <delay+0xa>
 8000002:	3801      	subs	r0, #1
 8000004:	bf00      	nop
 8000006:	3801      	subs	r0, #1
 8000008:	d2fc      	bcs.n	8000004 <delay+0x4>
 800000a:	4770      	bx	lr

0800000c <main>:
 800000c:	f44f 707a 	mov.w	r0, #1000	@ 0x3e8
 8000010:	bf00      	nop
 8000012:	3801      	subs	r0, #1
 8000014:	d1fc      	bne.n	8000010 <main+0x4>
 8000016:	4770      	bx	lr
```

到了这一步，`blink.elf` 就是咱们平时说的一份固件了。模板的构建脚本还会用 `objcopy` 从里面剥出纯二进制的 `.bin` 给烧录器用，那一层咱们到[编译链路那一页](../../00-foundations/05-golden-template/06-build-chain)再看。

## 平时这些中间产物看不见

咱们平时敲 `arm-none-eabi-gcc -mcpu=cortex-m3 -mthumb blink.c`，四个阶段一口气就跑完了，`.i` 和 `.s` 都属于临时的中间文件，跑完就删了，只给您留下最后一个 `.o` 或者可执行文件。想把四步的现场都留下来，gcc 有个现成的开关 `-save-temps`，手册说它把平时用完即删的中间文件永久存下来：

```bash
arm-none-eabi-gcc -mcpu=cortex-m3 -mthumb -nostartfiles \
    -T STM32F103C8TX_FLASH.ld -save-temps blink.c -o blink
ls
```

咱们跑完上面的命令，目录里就多了 `blink.i`、`blink.s`、`blink.o` 加上最后链出来的 `blink`，四步的现场全留下来了（这里的 `-o blink` 是故意的，咱们让它跟源文件 `blink.c` 用同一个名字，只是咱们把后缀去掉了）。这一页为了逐步贴输出是分四次跑的，效果跟上面的命令等价。

## 黄金模板把四步串进 CMakeLists

咱们回头看黄金模板的 `CMakeLists.txt`，它的两个选项段落正好骑在整条流水线的两头，上游管的是编译，下游管的是链接（完整的逐行解读在[CMakeLists 那一页](../../00-foundations/05-golden-template/02-cmakelists)）：

```cmake
add_compile_options(
    -mcpu=cortex-m3
    -mthumb
    -O2
    -Wall
    -Wextra
    -Wno-missing-field-initializers
    -ffunction-sections
    -fdata-sections
    -DUSE_HAL_DRIVER
    -DSTM32F103xB
)

target_link_options(${PROJECT_NAME}.elf PRIVATE
    -mcpu=cortex-m3
    -mthumb
    -flto
    -T${CMAKE_SOURCE_DIR}/firmware/STM32F103C8TX_FLASH.ld
    -nostartfiles
    -specs=nano.specs
    -specs=nosys.specs
    -Wl,--gc-sections
    -Wl,-Map=${PROJECT_NAME}.map
)
```

`add_compile_options` 里的十项落在一到三步上：预处理拿到两个 `-D`，编译拿到 `-O2` 和警告的开关，`-ffunction-sections -fdata-sections` 让每个函数和每个数据各占一个独立的小节。`target_link_options` 里的 `-Wl,` 前缀意思是把这个参数转交给链接器，`--gc-sections` 就是清掉没人用的节的扫帚，`-T` 指着链接脚本定地址。这些选项最后落进固件的哪些角落，[本章最后讲选项怎么落到 ELF 的那一页](./03-where-options-land)拿真固件查给您看。

还有一处得单独说的，是模板链接选项里的 `-flto`。手册对它的说明是：这个选项打开的是标准的链接期优化器，编译时它把函数体的内部表示写进目标文件的特殊 ELF 节，链接时再把所有的函数体读出来，当作同一个编译单元里的代码重新优化。照手册的说法，模板工程里有一部分编译的活被挪到了第四步。咱们拿仓库里的探针脚本对黄金模板固件跑一次 `size`（它负责把模板编好）：

```bash
.dsh/rewrite/tools/firmware_probe.sh size
```

```output
   text	   data	    bss	    dec	    hex	filename
   3012	     12	      4	   3028	    bd4	/home/charliechen/ST-forge/.dsh/rewrite/firmware/build/STM32F1.elf
```

58 个 HAL 源文件加咱们自己的代码，size 报回来的就是 3012 字节的代码和 12 字节的数据，这个数是咱们亲手拿探针量出来的。它是从哪省出来的，[编译链路那一页](../../00-foundations/05-golden-template/06-build-chain)有逐项的算法。

这一页咱们在电脑上把四道工序各跑了一遍，中间产物都留在了 `.dsh/rewrite/scratch/01-four-steps/` 里。烧到板子上才能看到的那个入口现象，咱们在链接那一段的后面留了实验槽位，真板接到手的时候，咱们回来把它填上。目标文件里节和符号的细节，咱们下一页接着看。

<ReferenceCard>
  <ReferenceItem
    id="1"
    author="Free Software Foundation"
    title="GCC 16.2 手册（gcc.info）"
    publisher="FSF"
    year="2026"
    chapter="Invoking GCC › Overall Options 条目，以及 -save-temps、-flto 条目"
    quotes="Compilation can involve up to four stages: preprocessing, compilation proper, assembly and linking, always in that order."
  />
  <ReferenceItem
    id="2"
    author="Free Software Foundation"
    title="GNU ld 手册（GNU Binutils 2.47，ld.info）"
    publisher="FSF"
    year="2026"
    chapter="Top › Overview"
    quotes="ld combines a number of object and archive files, relocates their data and ties up symbol references."
  />
  <ReferenceItem
    id="3"
    author="Free Software Foundation"
    title="GNU Binutils 手册（binutils.info 2.47）"
    publisher="FSF"
    year="2026"
    chapter="objdump、readelf、size 三个条目"
    quotes="The GNU size utility lists the section sizes and the total size for each of the binary files."
  />
</ReferenceCard>
