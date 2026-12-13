---
title: C 库在 main 做了什么
description: 启动文件调用的 __libc_init_array 到底做了什么，带构造函数属性的全局变量为什么在 main 以前就准备好了，裸机上为什么用 -nostartfiles 甩掉标准启动文件。咱们拿本机 GCC 与 GNU ld 手册的条目、newlib 库文件的真实成员和变体固件的反汇编，把这几件事一件件对上。
chapter: 6
order: 1
tags:
  - toolchain
  - newlib
difficulty: intermediate
---

# C 库在 main 做了什么

上一站的[逐行读启动文件](../../05-boot-and-clock/01-from-reset-to-main/03-read-the-startup-file)走到清零完成之后，咱们看见启动文件喊了一句 `bl __libc_init_array`，当时咱们只说它是 C 库带来的初始化函数，两张登记表是空的，它进去转一圈就出来了。咱们在这一页把“转一圈”里的东西翻给您看：这个函数每一步做了什么，如果工程里真有带构造函数属性的全局变量，它凭什么能在 main 以前就准备好，还有模板链接选项里的 `-nostartfiles`，为什么咱们要在裸机工程里用它把标准启动文件挡在门外。

咱们照旧在电脑上真跑，黄金模板固件的反汇编、本机 GCC 与 GNU ld 手册的条目、newlib 库文件的真实成员，全都原样贴给您。newlib 的文档咱们也要交代一句，笔者翻遍了手里的 newlib C 库手册，没有查到 `__libc_init_array` 的条目，所以这个函数的行为，咱们全部拿反汇编当证据，文档查到什么、查不到什么，咱们照实分开说。

## 模板链接选项里的三条

咱们打开 `project/0_template/CMakeLists.txt`，跟 C 运行时有关的选项就摆在链接那一段里：

```cmake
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

`-specs` 的两条管的是换哪套 C 库、系统调用桩怎么补，细节咱们留给下一页[系统调用桩与两个 specs 文件](./02-syscalls-and-specs)。这一页的主角是 `-nostartfiles`，它决定链接的时候哪些文件不许进来。

## 启动文件是些什么文件，甩掉会怎样

咱们翻开本机 GCC 16.2.0 的手册（info 格式的 `gcc.info`，Link Options 的一节），咱们在 `-nostartfiles` 的条目下读到这样的话，链接的时候不使用标准的系统启动文件，标准 C 库本身照常给咱们用<RefLink id="1" preview="gcc.info, Node: Link Options, -nostartfiles 条目" />。平时说的启动文件，是 GCC 在每次链接时悄悄塞进来的几个目标文件，常见的有 `crt0.o`、`crti.o`、`crtn.o` 几个（crt 是 C run time 的缩写），桌面上咱们见惯的 `_start` 入口就由它们提供，`exit` 的后事也归它们收拾，环境变量的准备同样是它们的活。裸机这块地上，这些事由咱们的启动文件 `startup_stm32f103xb.s` 和链接脚本包了。要是咱们再让标准启动文件进来，两边就打起来了。

打架的样子咱们真跑给您看。笔者在一个变体工程里把 `-nostartfiles` 从链接选项里删掉，其余的一个字都没动，重新链接的命令在这里：

```bash
cmake -S . -B build-nostart && cmake --build build-nostart
```

```output
/usr/arm-none-eabi/bin/ld: CMakeFiles/STM32F1.elf.dir/firmware/system.c.obj: in function `_init':
system.c:(.text._init+0x0): multiple definition of `_init';
/usr/lib/gcc/arm-none-eabi/16.2.0/thumb/v7-m/nofp/crti.o:(.init+0x0): first defined here
collect2: error: ld returned 1 exit status
```

报错说 `_init` 这个符号定义了两回，一回在咱们的 `system.c` 里（模板自己写的空函数），另一回出在标准的启动文件 `crti.o` 里，占在前头的正是它了。这一行输出把道理讲完了：标准启动文件带来的东西，裸机工程要么已经有了，要么根本用不上，所以模板用 `-nostartfiles` 把它们挡在门外。手册在 `-nodefaultlibs` 和 `-nostdlib` 两个相邻条目里还提醒咱们一句，编译器不跟咱们打招呼，自己就生成对 `memcmp`、`memset`、`memcpy`、`memmove` 这几个函数的调用，平时这些调用咱们不用管，C 库替咱们接住。咱们用了 `-nostartfiles` 之后，甩掉的只是启动文件，C 库本体还在咱们手里，所以这几个调用不缺人管。

## __libc_init_array 做了什么，反汇编里看

前面对 `__libc_init_array` 咱们只有启动文件里那一句调用，它的本体住在哪，咱们查库文件就知道。对 newlib 的 nano 版本库（`libc_nano.a`，`nano.specs` 选中的就是它）跑 `nm`，咱们把符号索引开起来：

```bash
arm-none-eabi-nm --print-armap \
  $(arm-none-eabi-gcc -print-file-name=libc_nano.a) | grep __libc_init_array
```

```output
__libc_init_array in libc_a-init.o
```

它来自库里的 `libc_a-init.o` 成员。至于它干了什么，文档里咱们没查到条目，改用反汇编的办法来看它。咱们对黄金模板固件跑：

```bash
.dsh/rewrite/tools/firmware_probe.sh objdump -d --disassemble=__libc_init_array
```

```output
08000b58 <__libc_init_array>:
 8000b58:	b570      	push	{r4, r5, r6, lr}
 8000b5a:	2600      	movs	r6, #0
 8000b5c:	4c0c      	ldr	r4, [pc, #48]	@ (8000b90 <__libc_init_array+0x38>)
 8000b5e:	4b0d      	ldr	r3, [pc, #52]	@ (8000b94 <__libc_init_array+0x3c>)
 8000b60:	1b1d      	subs	r5, r3, r4
 8000b62:	ebb6 0fa5 	cmp.w	r6, r5, asr #2
 8000b66:	d109      	bne.n	8000b7c <__libc_init_array+0x24>
 8000b68:	2600      	movs	r6, #0
 8000b6a:	f7ff fb2d 	bl	80001c8 <_init>
 8000b6e:	4c0a      	ldr	r4, [pc, #40]	@ (8000b98 <__libc_init_array+0x40>)
 8000b70:	4b0a      	ldr	r3, [pc, #40]	@ (8000b9c <__libc_init_array+0x44>)
 8000b72:	1b1d      	subs	r5, r3, r4
 8000b74:	ebb6 0fa5 	cmp.w	r6, r5, asr #2
 8000b78:	d105      	bne.n	8000b86 <__libc_init_array+0x2e>
 8000b7a:	bd70      	pop	{r4, r5, r6, pc}
 8000b7c:	f854 3b04 	ldr.w	r3, [r4], #4
 8000b80:	4798      	blx	r3
 8000b82:	3601      	adds	r6, #1
 8000b84:	e7ed      	b.n	8000b62 <__libc_init_array+0xa>
 8000b86:	f854 3b04 	ldr.w	r3, [r4], #4
 8000b8a:	4798      	blx	r3
 8000b8c:	3601      	adds	r6, #1
 8000b8e:	e7f1      	b.n	8000b74 <__libc_init_array+0x1c>
 8000b90:	08000bc4 	.word	0x08000bc4
 8000b94:	08000bc4 	.word	0x08000bc4
 8000b98:	08000bc4 	.word	0x08000bc4
 8000b9c:	08000bc4 	.word	0x08000bc4
```

咱们把这段读给您听。函数在结尾备了四个地址，摆在段尾的 `.word` 里，两两凑成一对的，一对是 preinit 数组的头和尾，另一对是 init 数组的头和尾。程序进函数以后分三步走：头一段从首地址往尾地址扫，每四个字节取一个函数地址，用 `blx` 调过去（这里的 `asr #2` 就是除以四，表里有几项咱们拿它数出来的）。preinit 表咱们扫完，函数中间还喊了一声 `bl _init`。接着咱们扫第二张表，动作是一样的，取地址、调用。两张登记表的地址，就是咱们在上一站见过的 `__preinit_array_start/end` 和 `__init_array_start/end`。

黄金模板工程里两张表都是空的，这个说法咱们拿符号表验一遍：

```bash
.dsh/rewrite/tools/firmware_probe.sh nm | grep -E 'preinit|init_array|_init'
```

```output
08000bc4 t __init_array_end
08000bc4 t __init_array_start
08000b58 T __libc_init_array
08000bc4 t __preinit_array_end
08000bc4 t __preinit_array_start
080001c8 T _init
```

首尾两个符号的值相同，咱们就知道表长是零了，循环体咱们一次都不会进。`_init` 在 `system.c` 里就是咱们看到的那个空函数，反汇编里给咱们剩的只有一句返回：

```bash
.dsh/rewrite/tools/firmware_probe.sh objdump -d --disassemble=_init
```

```output
080001c8 <_init>:
 80001c8:	4770      	bx	lr
```

还有一个符号是咱们没见到的：`_fini`。笔者特意去找过它，没找到它的影子。桌面程序的退出流程会调它，裸机上咱们没人喊它，`--gc-sections` 把它裁掉了，所以 `nm` 里查不到。库里其实备着一个配套的 `__libc_fini_array`（同一条 `nm --print-armap` 的输出里能看到它住在 `libc_a-fini.o`），咱们的固件也没有把它链接进来，因为咱们谁都没有引用过它。

## 带构造函数的全局变量，凭什么在 main 以前就准备好

C 语言里您可以给函数挂一个构造函数属性，写法是给函数挂上 `__attribute__((constructor))` 的属性。挂上了之后，这个函数咱们不用显式调用，编译器却给咱们保证，它在 main 以前替咱们跑一遍，全局的初始化就写在这里面。它凭什么成立？咱们把机制从头走一遍，一共三步：编译器把函数地址登记进一个段，链接脚本把散在各处的登记收拢成一张表，运行时 `__libc_init_array` 把表里的地址挨个调用。

笔者动手试的时候还吃过一个亏，原样交代给您。空函数体直接挂上了属性，笔者写的第一版竟然不行，工程开着 `-O2` 的优化，空函数没有任何的副作用，编译器在进链接器之前就把它整个删了，属性也跟着没了。想让咱们写的函数活下来，函数里就得真写点有用的东西。下面是能用的版本，咱们改在 `main.c` 里：

```c
volatile unsigned constructed = 0;

__attribute__((constructor))
static void hello_before_main(void) {
  /* 这个函数没有人调用它，等着看谁在 main 以前把它跑起来 */
  constructed = 0xA5A5;
}
```

编译命令照黄金模板的那套来，变体工程咱们放在 `.dsh/rewrite/scratch/01-before-main-c-library/ctor/` 下面：

```bash
cmake -S . -B build && cmake --build build
```

```output
/usr/arm-none-eabi/bin/ld: warning: STM32F1.elf has a LOAD segment with RWX permissions
Generating STM32F1.bin
   text	   data	    bss	   dec	    hex	filename
   3028	     16	      8	 3052	    bec	/home/charliechen/ST-forge/.dsh/rewrite/scratch/01-before-main-c-library/ctor/0_template/build/STM32F1.elf
[100%] Built target STM32F1.elf
```

编译过了，咱们看符号表里两张表还空不空：

```bash
arm-none-eabi-nm build/STM32F1.elf | grep -E 'init_array|preinit|hello_before_main'
```

```output
08000bd8 d __init_array_end
08000bd4 d __init_array_start
08000b68 T __libc_init_array
08000bd4 d __preinit_array_end
08000bd4 d __preinit_array_start
0800010c t hello_before_main
```

init 数组这一回有了长度，首尾差了四个字节，咱们一算就知道，正好装下一项的长度。表里装的是什么，咱们把那段内存的字节直接打出来：

```bash
arm-none-eabi-objdump -s -j .init_array build/STM32F1.elf
```

```output
Contents of section .init_array:
 8000bd4 0d010008                             ....
```

四个字节按小端的顺序拼起来，咱们得到的是 `0x0800010d`（小端是这颗芯片往内存里摆多字节整数的顺序，最低的那个字节排在前头，上一步打出的四个字节 `0d010008` 就是这么摆的）。您拿它对 `nm` 里 `hello_before_main` 的地址 `0x0800010c`，多出来的 1 是 Thumb 指令集的标志位（处理器站的[xPSR 与 Thumb 位那一页](../../02-processor/01-programming-model/05-xpsr-and-thumb)讲过，跳转地址最低位置 1 表示去那边执行 Thumb 代码），去掉标志位就是函数本尊了。咱们照这就看明白了，表里存的就是函数的地址。咱们再看 `__libc_init_array` 在这个变体固件里变成了什么样：

```bash
arm-none-eabi-objdump -d --disassemble=__libc_init_array build/STM32F1.elf | grep -E 'word|_init'
```

```output
 8000b7a:	f7ff fb2d 	bl	80001d8 <_init>
 8000ba0:	08000bd4 	.word	0x08000bd4
 8000ba4:	08000bd4 	.word	0x08000bd4
 8000ba8:	08000bd4 	.word	0x08000bd4
 8000bac:	08000bd8 	.word	0x08000bd8
```

结尾最后一对地址变成了 `0x08000bd4` 到 `0x08000bd8`，循环会把表里那一项调过去的。整条链到这里对上了：编译器看到构造函数属性，把函数地址写进 `.init_array` 段。链接脚本里的 `KEEP(*(SORT(.init_array.*)))` 把散落各处的登记项收拢成表，两头各给咱们埋一个起止符号。启动文件喊了 `__libc_init_array`，它对着起止符号给咱们扫表调用。咱们在上一站看到的“空表转一圈”，和这里的“一项调一次”，是同一段代码的两种处境。

如果您想让几个构造函数排个次序，GCC 支持带编号的写法 `__attribute__((constructor(101)))`，编号小的排在前面。排序是链接器干的活，本机 GNU ld 2.47 的手册（info 格式的 `ld.info`）在 `SORT_BY_INIT_PRIORITY` 条目下写着，它按 GCC 的 `init_priority` 属性编码在段名里的数字，把 `.init_array.NNNNN` 各段给咱们升序排好，再放进输出的文件<RefLink id="2" preview="ld.info, SORT_BY_INIT_PRIORITY 条目" />。链接脚本里 `SORT(.init_array.*)` 的星号通配，接的正是带编号的段名。

咱们把顺序画成图了，后面的每一步都能回到图上找位置：

```mermaid
flowchart TB
    A["Reset_Handler：搬 .data、清 .bss"] --> B["__libc_init_array"]
    B --> C["扫 preinit 数组，有登记就调用"]
    C --> D["bl _init（模板里是空函数）"]
    D --> E["扫 init 数组，构造函数在这里挨个跑"]
    E --> F["bl main"]
```

## 裸机为什么用不着完整的启动文件

证据凑齐了，这个问题就好答了。桌面程序的标准启动文件要干的活，是给有操作系统的环境收拾场面：准备环境变量的指针，登记退出的清理，处理命令行的参数，把 `argc` 和 `argv` 递给咱们的 main，程序结束时它还要走 `exit` 把 `_fini` 一路的清理函数喊一遍。裸机上没有场面可收拾的，咱们的 main 不带参数也不返回，咱们也不用准备任何退路，因为咱们没有操作系统可退出，`_fini` 咱们没人喊（前面 `nm` 里找不到它，就是证据了）。

真正在 main 以前必须干的活，咱们数得出来三件：把 `.data` 的初值从 Flash 搬进 SRAM，把 `.bss` 清成零的活咱们也要干，初始化数组咱们替它跑一遍。头两件 ST 的启动文件自己写了，第三件咱们交给 `__libc_init_array`，它住在 C 库的里面，跟启动文件倒是无关。数组的本体由链接脚本收集，`_init` 由咱们自己在 `system.c` 里给一个空函数应付。既然每一样都有了自己的着落，标准启动文件带进来的反而会跟咱们打架（`_init` 重复定义那一幕您刚才见过了），所以模板用 `-nostartfiles` 把它们挡掉了，只留 C 库的本体，再拿 `-specs=nano.specs` 换成给单片机瘦身过的 nano 版本库。

咱们常见的配法是自带启动文件，中间加上 `-nostartfiles` 的声明，再给链接加上 nano 库的选项，Cortex-M 裸机工程里各家例程的写法大同小异。笔者验证过的范围是本模板加本机的 arm-none-eabi 工具链，版本是 GCC 16.2.0 与 binutils 2.47 的组合，C 库用的是 newlib 的 nano 版本。您要是换了工具链版本，把这一页的几条命令重跑一遍就能重新对上。

## 在真板上把这条链看见

::: details 实验记录（待补）
验证层：真板（咱们手里的开发板，咱们用调试器单步就能看到）。
要观察什么：咱们在 `hello_before_main` 的头一行设断点，单步走出它之后看 `constructed` 变量的值。
预期现象：调试器在 `__libc_init_array` 的循环里停进 `hello_before_main`，咱们走完后读 `constructed`，读回来的是 `0xA5A5`，这时调用栈里还没有咱们的 `main`，咱们能对上其中的理由，`__libc_init_array` 在 `bl main` 之前就把数组跑完了（启动文件原文与本页的反汇编都能对上）。
手册依据：GCC 手册 `-nostartfiles` 条目讲清了启动文件的来路，本页的反汇编输出是运行时行为的直接证据。
记录：待填的模板，咱们还没在开发板上验证过。
:::

<ReferenceCard>
  <ReferenceItem
    id="1"
    title="GCC 16.2.0 Manual, Link Options"
    author="Free Software Foundation"
    chapter="-nostartfiles 与 -specs=FILE 条目"
    quotes="Do not use the standard system startup files when linking. The standard system libraries are used normally."
  />
  <ReferenceItem
    id="2"
    title="GNU ld 2.47 manual, SORT_BY_INIT_PRIORITY"
    author="Free Software Foundation"
    chapter="Linker Script 语言一节"
    quotes="SORT_BY_INIT_PRIORITY will sort sections into ascending numerical order of the GCC init_priority attribute encoded in the section name before placing them in the output file."
  />
  <ReferenceItem
    id="3"
    title="Newlib C Library Manual"
    author="Red Hat"
    url="https://sourceware.org/newlib/libc.html"
  />
</ReferenceCard>
