---
title: 系统调用桩与两个 specs 文件
description: 咱们把 printf 和 malloc 请进固件，看链接器为什么报错、桩函数长什么样，再逐行读 nano.specs 和 nosys.specs 的原文，弄清没有操作系统时输出和内存分配靠谁兜底。
chapter: 6
order: 2
tags:
  - toolchain
  - newlib
difficulty: intermediate
---

# 系统调用桩与两个 specs 文件

[上一页咱们跟着 C 库走完了 main 之前的活](./01-before-main-c-library)，链接选项里 `-specs` 的那两行，上一页把细节留给了这一页，咱们现在就把这两行逐行读掉。还有一个问题咱们也要答：要是您在 C 里写 `printf`，您写下的字符会被它送哪去呢？咱们的板子上没有屏幕，也没有替咱们管文件的操作系统，`malloc` 想要内存的时候又去找谁要呢？这一页咱们就把两个问题答掉，答案落在的是两个小文件上，一个的名字叫 nano.specs，另一个的名字叫 nosys.specs，黄金模板的构建脚本里每个都引用了一次，咱们把它们逐行读一遍，再把桩函数的反汇编翻给您看。

::: warning
咱们把最容易让人白折腾的事实摆在最前面：黄金模板这样配了 nano.specs 和 nosys.specs 之后，咱们的工程能编译、能链接、能烧录，`printf` 的调用也不会报错，但是一个字都不会输出。桩函数把您的请求原样吞掉，返回的是失败，程序继续跑自己的。想真正看到输出的话，您得自己把 `_write` 改道到串口，咱们在调试系统的章节动手做。
:::

## 没有操作系统，系统调用谁来做

概念咱们直接摆出来。printf、malloc 这些 C 库函数干活的时候，都要请操作系统帮忙：printf 想交出去的字节，最终是 write 替它递给系统的，malloc 想要的那块堆内存，最终是 sbrk 替它要来的。newlib 的手册在 System Calls（系统调用）一章开头就把裸机的情况挑明了说：这些子程序如果系统不提供，最极端的情形是咱们在裸板（bare board）上开发，手边连一个操作系统都没有的，那您至少要提供 do-nothing stubs（什么都不干的桩函数），您的程序才能跟 libc.a 链接起来<RefLink id="1" preview="newlib 手册 System Calls 一章：bare board 系统至少需要 do-nothing stubs 才能链接" />。

所以桩听起来神秘，其实是一串名字固定的小函数：`_write`、`_read`、`_sbrk`、`_close`、`_fstat`、`_isatty`、`_lseek` 这些。C 库认的只有名字，谁提供了谁就生效。您不提供的话，链接器就从 nosys 的库里抓一份假的来顶数（您可以把 nosys 理解成 no system，系统不存在的意思）。您提供了自己的版本，链接器就用您的版本，假的那套没人引用了。

## 电脑上真跑：把 printf 和 malloc 请进固件

咱们不空谈。黄金模板（前面各章一直在用的点灯工程）的 main 里没有 printf 也没有 malloc，所以咱们拿 nm 查它的符号表，让您看看这些桩在不在里面：

```bash
cd /home/charliechen/ST-forge
.dsh/rewrite/tools/firmware_probe.sh nm | grep -E " _write$| _sbrk$| _read$| _close$| _fstat$| _isatty$| _lseek$"
```

```output
（grep 一条都没有匹配上，退出码 1）
```

结果是一条都没有。原因咱们在[读 map 文件那一页](../02-linker-script-and-map/03-reading-the-map)见过：没人引用的代码，链接器的 `--gc-sections` 会当垃圾收走，桩自然也跟着消失了。

那咱们把 printf 和 malloc 请进来试试。笔者把黄金模板复制了一份放进 scratch 目录，把 main 改成了这样：

```c
#include "stm32f1xx_hal.h"
#include <stdio.h>
#include <stdlib.h>

int main(void) {
  HAL_Init();
  printf("hello %d\n", 42);
  void *p = malloc(64);
  printf("p = %p\n", p);
  while (1) { }
}
```

编译这一步咱们是过了的，链接却停下来了。报错和告警咱们贴在下面（都是链接器的原文，路径都挺长的，咱们照实贴）：

```output
/usr/arm-none-eabi/bin/ld: /usr/lib/gcc/arm-none-eabi/16.2.0/../../../../arm-none-eabi/lib/thumb/v7-m/nofp/libg_nano.a(libc_a-writer.o): in function `_write_r':
/build/arm-none-eabi-newlib/src/build-nano/arm-none-eabi/thumb/v7-m/nofp/newlib/../../../../../../newlib-4.6.0.20260123/newlib/libc/reent/writer.c:49:(.text._write_r+0x10): warning: _write is not implemented and will always fail
/usr/arm-none-eabi/bin/ld: /usr/lib/gcc/arm-none-eabi/16.2.0/../../../../arm-none-eabi/lib/thumb/v7-m/nofp/libnosys.a(sbrk.o): in function `_sbrk':
sbrk.c:(.text._sbrk+0x18): undefined reference to `end'
collect2: error: ld returned 1 exit status
```

这些输出恰好把本页的两位主角都请出来了。链接器给出的顺序是 warning 在前、error 在后，咱们不照这个顺序走：error 让链接停了下来，所以咱们把它放在前头处理，链接跑通了再回头收拾 warning。

## error 在说：链接脚本欠一个符号

`undefined reference to 'end'` 是链接器停下来的原因。libnosys 的 `_sbrk` 在第一次被调用时要从一个叫 `end` 的符号取堆起点，可咱们的链接脚本里没人定义它，链接器找不着就退了。`end` 不是 C 代码里的变量，它该由链接脚本在摆完所有段之后顺手给出的，脚本的写法就是给位置计数器起个名字。ld 手册里说过了，点号 `.` 的值永远是当前的输出位置计数器，咱们可以拿它当普通符号用在表达式里<RefLink id="2" preview="GNU ld 手册 The Location Counter 一节：点号存当前输出位置计数器" />。

咱们在 scratch 里复制出来的链接脚本末尾，.bss 段的收尾处加了一行：

```ld
.bss :
  {
    _sbss = .;
    *(.bss*)
    *(COMMON)
    _ebss = .;
    end = .;   /* 试验脚本加的：堆锚点，跟在 .bss 后面 */
  } >RAM
```

加完之后咱们重新链接，就过了：

```bash
cd .dsh/rewrite/scratch/02-syscalls-and-specs/tmpl
cmake --build build -j4
```

```output
[ 93%] Linking C executable SCRATCH1.elf
Generating SCRATCH1.bin
   text	   data	    bss	    dec	    hex	filename
   4615	    104	    340	   5059	   13c3	/home/charliechen/ST-forge/.dsh/rewrite/scratch/02-syscalls-and-specs/tmpl/build/SCRATCH1.elf
[100%] Built target SCRATCH1.elf
```

链接过了，但是 warning 还在，这个咱们马上看。黄金模板的脚本没写 `end`，因为它的 main 里没人用 malloc，所以这个符号没人引用。您要是打算在自己的工程里用 malloc，这行您得加上，另外记得[读 map 文件那一页](../02-linker-script-and-map/03-reading-the-map)算过的内存预算里给堆留出位置。

## warning 在说：桩是假的

warning 里的 `_write is not implemented and will always fail`，出处是 libg_nano.a（newlib-nano 版 C 库）里的 writer.o。它告诉咱们一件重要的事：C 库内部并不直接调 `_write`，中间隔了一层叫 `_write_r` 的函数，末尾的 `_r` 是 reentrant（再入）的缩写。newlib 手册解释过这层包装的用途：库的例程需要再入能力，所以 libc 为每个系统接口准备了一个再入版本（比如 write 的再入版本叫 `_write_r`），它们靠一块保留的全局数据区来实现再入<RefLink id="3" preview="newlib 手册 Reentrant covers for OS subroutines 一节：库为系统接口提供再入包装" />。

整条调用链的样子，咱们画出来是这样的：

```mermaid
flowchart LR
    A[printf] --> B[_vfprintf_r]
    B --> C[_write_r]
    C --> D[_write 桩函数]
    D --> E[errno 写成 ENOSYS，返回 -1]
```

包装层怎么工作，咱们看反汇编就清楚了，直接对链接好的固件下手：

```bash
arm-none-eabi-objdump -d --disassemble=_write_r build/SCRATCH1.elf
```

```output
08000eb0 <_write_r>:
 8000eb0:	b538      	push	{r3, r4, r5, lr}
 8000eb2:	4605      	mov	r5, r0
 8000eb4:	4608      	mov	r0, r1
 8000eb6:	4611      	mov	r1, r2
 8000eb8:	2200      	movs	r2, #0
 8000eba:	4c05      	ldr	r4, [pc, #20]	@ (8000ed0 <_write_r+0x20>)
 8000ebc:	6022      	str	r2, [r4, #0]
 8000ebe:	461a      	mov	r2, r3
 8000ec0:	f000 f976 	bl	80011b0 <_write>
 8000ec4:	1c43      	adds	r3, r0, #1
 8000ec6:	d102      	bne.n	8000ece <_write_r+0x1e>
 8000ec8:	6823      	ldr	r3, [r4, #0]
 8000eca:	b103      	cbz	r3, 8000ece <_write_r+0x1e>
 8000ecc:	602b      	str	r3, [r5, #0]
 8000ece:	bd38      	pop	{r3, r4, r5, pc}
 8000ed0:	200001b4 	.word	0x200001b4
```

咱们逐段读给您听。开头几个 mov 在挪参数的位置：再入版本比普通版本多出的第一参数是指向再入结构体的指针，咱们知道它在 r0 里，包装层把它挪进了 r5，把 r0 腾了出来，然后把 write 本来该有的参数依次往前递了一格。接着它把 0 存进 r4 指向的地址（0x200001b4），那是在给这次调用清 errno 的值（errno 是错误码变量，C 库用它记录上次失败的原因）。然后 `bl _write` 调真正的桩。桩回来之后的那一步，`adds r3, r0, #1` 检查的就是返回值是不是 -1（-1 加 1 等于零），失败的话走失败分支，它把 r4 指向的 errno 搬进再入结构体，这样您在 C 里用 errno 宏查询时能读到。

那真正的 `_write` 长什么样呢？咱们把它反汇编出来：

```bash
arm-none-eabi-objdump -d --disassemble=_write build/SCRATCH1.elf
```

```output
080011b0 <_write>:
 80011b0:	2258      	movs	r2, #88	@ 0x58
 80011b2:	4b02      	ldr	r3, [pc, #8]	@ (80011bc <_write+0xc>)
 80011b4:	f04f 30ff 	mov.w	r0, #4294967295	@ 0xffffffff
 80011b8:	601a      	str	r2, [r3, #0]
 80011ba:	4770      	bx	lr
 80011bc:	200001b4 	.word	0x200001b4
```

它的全部工作就五条指令。88 是 errno 里 ENOSYS 的编号（ENOSYS 的全名是 function not implemented，函数没实现的意思），咱们在工具链自带的 sys/errno.h 里核对过，里面写的是 `#define ENOSYS 88`。这几条指令干的事是：把 errno 写成 88，把返回值设成了 -1（0xffffffff），然后就返回了。传进来的缓冲区地址和长度，桩是碰都没碰的。do-nothing stub 的本体就这样了。剩下的 `_read`、`_close`、`_fstat`、`_lseek` 咱们也都反汇编过，长得跟它一模一样的，只有 `_isatty` 的返回值略有不同，它设成的是 0，errno 还是写了 88。

`_sbrk` 是七个桩里唯一干实事的，咱们把它也翻出来：

```bash
arm-none-eabi-objdump -d --disassemble=_sbrk build/SCRATCH1.elf
```

```output
08001194 <_sbrk>:
 8001194:	4a04      	ldr	r2, [pc, #16]	@ (80011a8 <_sbrk+0x14>)
 8001196:	4905      	ldr	r1, [pc, #20]	@ (80011ac <_sbrk+0x18>)
 8001198:	6813      	ldr	r3, [r2, #0]
 800119a:	2b00      	cmp	r3, #0
 800119c:	bf08      	it	eq
 800119e:	460b      	moveq	r3, r1
 80011a0:	4418      	add	r0, r3
 80011a2:	6010      	str	r0, [r2, #0]
 80011a4:	4618      	mov	r0, r3
 80011a6:	4770      	bx	lr
 80011a8:	200001b8 	.word	0x200001b8
 80011ac:	200001bc 	.word	0x200001bc
```

读这段需要知道两个地址的身份，咱们拿 nm 来问：

```bash
arm-none-eabi-nm build/SCRATCH1.elf | grep -E "heap_end|_ebss| errno$| end$"
```

```output
200001bc B _ebss
200001bc B end
200001b4 B errno
200001b8 b heap_end.0
```

咱们对上了。0x200001b8 是 libnosys 里 `_sbrk` 的静态变量，名字咱们认出来了，它叫的是 heap_end.0，小写 b 表示它是个局部的符号，0x200001bc 是 `end` 的地址，它跟启动文件清零循环的终点 `_ebss` 落在同一个地址。所以 `_sbrk` 的逻辑是这样的：第一次被调用时堆指针还是 0，它就拿 `end`（也就是 .bss 的末尾）当堆的起点。之后的每次调用，它把当前堆指针加上调用方要的字节数存回去，返回的是加之前的旧值。malloc 拿到这个返回地址，就能切自己的小块了。

这个实现有个您得留意的短处：堆是只管往前拱的，长到栈里去了它也不查。栈顶在 0x20005000（20KB SRAM 的末尾，这个值是链接脚本里 `_estack = ORIGIN(RAM) + LENGTH(RAM)` 定的，咱们在[讲链接脚本语法那一页](../02-linker-script-and-map/01-linker-script-syntax)见过它）。启动文件把它当向量表的第一项，复位时 SP 装的就是它。堆从 0x200001bc 的位置往上长，栈从 SRAM 的顶上往下长，中间没有任何的检查。newlib 手册给的 sbrk 参考实现里，专门有一段拿 heap_end 跟 stack_ptr 比较的代码，heap_end 超过了 stack_ptr 的话，它就写下了 “Heap and stack collision” 的信息，然后就调 abort 了<RefLink id="4" preview="newlib 手册 sbrk 条目的最小实现，heap_end 超过 stack_ptr 就 abort" />。libnosys 的桩没带这段检查，malloc 要多了内存的时候，坏的是您的数据，报错是一条都不会有的。

## specs 文件：把选库的活写成配置

还剩一个问题咱们没答，链接器是从哪儿找来 libnosys 和 libc_nano 的？咱们既没在命令行写 `-lnosys` 也没写 `-lc_nano`，这些是 gcc 驱动替咱们加的，加什么由 specs 文件说了算。specs 是 gcc 驱动的配置文件，名字是 specifications 的缩写，gcc 手册对 `-specs=` 选项的原文解释是：编译驱动在读入标准的 specs 文件之后，再处理您给的文件，用来覆盖驱动决定传给 cc1、as、ld 等子程序的开关。您可以给多个 specs 文件，gcc 按从左到右的顺序依次处理<RefLink id="5" preview="GCC 手册 -specs 选项：处理后读入的 specs 文件，多个时从左到右" />。

黄金模板的链接选项里，specs 引用了两份，咱们是这么写的：

```bash
-specs=nano.specs -specs=nosys.specs
```

两份文件都在咱们的本机工具链里，咱们用 gcc 自己把它们找出来再读：

```bash
arm-none-eabi-gcc -print-file-name=nano.specs
cat $(arm-none-eabi-gcc -print-file-name=nano.specs)
```

```output
/usr/lib/gcc/arm-none-eabi/16.2.0/../../../../arm-none-eabi/lib/nano.specs
%rename link                nano_link
%rename link_gcc_c_sequence                nano_link_gcc_c_sequence
%rename cpp_unique_options		nano_cpp_unique_options

*cpp_unique_options:
-isystem =/include/newlib-nano %(nano_cpp_unique_options)

*nano_libc:
-lc_nano

*nano_libgloss:
%{specs=rdimon.specs:-lrdimon_nano} %{specs=nosys.specs:-lnosys}

*link_gcc_c_sequence:
%(nano_link_gcc_c_sequence) --start-group %G %(nano_libc) %(nano_libgloss) --end-group

*link:
%(nano_link) %:replace-outfile(-lc -lc_nano) %:replace-outfile(-lg -lg_nano) %:replace-outfile(-lrdimon -lrdimon_nano) %:replace-outfile(-lstdc++ -lstdc++_nano) %:replace-outfile(-lsupc++ -lsupc++_nano)

*lib:
%{!shared:%{g*:-lg_nano} %{!p:%{!pg:-lc_nano}}%{p:-lc_p}%{pg:-lc_p}}
```

咱们不逐行抠语法，只把它干的三件事读出来。咱们说的第一件事，是 `*cpp_unique_options` 那段给预处理加了 `-isystem =/include/newlib-nano`，头文件搜索路径里多出一个 newlib-nano 专用的目录，咱们拿 `-v` 让 gcc 自己打印搜索路径验证过，排在第一项的就是 `/usr/arm-none-eabi/include/newlib-nano`。第二件事是 `*nano_libc` 把 C 库换成了 `-lc_nano`，这就是 nano 的含义：newlib-nano 是 newlib 为微控制器裁的小号版本，printf 里没有浮点格式化的支持，换来的是代码小得多。第三件事是 `*nano_libgloss` 那行的条件选择：链接命令里同时给了 nosys.specs 就补 `-lnosys`，给了 rdimon.specs（半主机调试用的运行库）就补 `-lrdimon_nano`。咱们的命令行里写了 `-specs=nosys.specs`，所以 `-lnosys` 被选中，假桩就从 libnosys.a 里来了。

nosys.specs 的内容更短，咱们看全部的原文就下面几行：

```bash
cat $(arm-none-eabi-gcc -print-file-name=nosys.specs)
```

```output
%rename link_gcc_c_sequence                nosys_link_gcc_c_sequence

*nosys_libgloss:
-lnosys

*nosys_libc:
%{!specs=nano.specs:-lc} %{specs=nano.specs:-lc_nano}

*link_gcc_c_sequence:
%(nosys_link_gcc_c_sequence) --start-group %G %(nosys_libc) %(nosys_libgloss) --end-group
```

它管的也是同一件事的另一头：给链接命令补 `-lnosys`，再决定 C 库用哪份（您同时给了 nano.specs 就用 `-lc_nano`，没给就用普通的 `-lc`）。两个文件都定义了 `link_gcc_c_sequence`，gcc 按从左到右的顺序处理，排在后面的 nosys.specs 用 `%rename` 把自己的版本改了名，再让新的名字顶上去，两个文件就这么接上了。库清单最后包在 `--start-group` 和 `--end-group` 的中间，ld 手册解释过这对标记的用途：让链接器反复扫这组库，直到不再产生新的未解析引用为止<RefLink id="6" preview="GNU ld 手册：--start-group 与 --end-group 让链接器反复扫描库组" />，库之间的相互依赖就不用担心顺序了。

## nano 版和全量版差多少

咱们说 nano 版小得多，这话咱们得拿数字来撑。上面 5059 字节的固件是用 nano.specs 链的，咱们把同样一组目标文件换成只给 nosys.specs（C 库落回全量 newlib）再链一遍，咱们拿 size 对比：

```bash
arm-none-eabi-size nano.elf full.elf
```

```output
   text	   data	    bss	    dec	    hex	filename
   4615	    104	    340	   5059	   13c3	nano.elf
  31424	   1728	    388	  33540	   8304	full.elf
```

代码是同一份的，text 从 4615 字节涨到了 31424 字节，差出了近 27KB。大头在 printf：全量版的 printf 支持浮点格式化，把一大块格式化 machinery 拉进了固件。咱们这块板子总共 64KB Flash，两种选择的差别够放下半个工程。这就解释了黄金模板为什么默认 nano.specs。

::: details 实验记录（待补）
验证层：真板（咱们手里的 Blue Pill，输出靠调试器接的串口或 RTT 来看）。
要观察什么：咱们把 `_write` 改道到 USART1 之后，printf 的输出能不能从串口助手里读出来。
预期现象：咱们应当能读到 hello 42 和 malloc 返回的地址，地址要落在 0x200001bc 之后的 SRAM 里。
手册依据：RM0008 的 USART 章节讲了发送标志位的轮询流程，newlib 手册的 write 条目讲了输出改道的位置。
记录：待填的模板，咱们还没在开发板上验证过，改道的做法在调试系统的章节动手。
:::

## 全章自检

本章到这就收尾了，下一章咱们把代码搬进 SRAM 里跑，具体做法咱们放在[把函数搬进 SRAM 执行那一页](../04-run-from-ram/01-run-from-ram)讲了。走之前咱们把这一章的要点列成一张自查表，每一条都是前面真验证过的，您可以照着逐条核对：

- 复位之后，启动文件把 `.data` 从 Flash 搬进 RAM，再把 `.bss` 清零，搬运和清零的地址都来自链接脚本给的符号。
- C 库在 main 之前跑完了初始化函数数组等准备，这部分上一页逐行看过。
- 没有操作系统的话，printf 和 malloc 依赖的 `_write`、`_sbrk` 这些桩由 nosys 库提供假实现，输出就静默失败了，堆从 `end`（.bss 的末尾）往上长，没有栈溢出的检查。
- nano.specs 把 C 库换成了 newlib-nano，头文件路径里多出了 newlib-nano 的目录。nosys.specs 补上了 `-lnosys`。同一份代码在两种库下 text 差了近 27KB。
- malloc 要用的话，链接脚本得定义 `end` 这个符号。栈在 SRAM 的顶端往下长，堆和栈之间没有保护。

哪一条对不上的话，您回到对应的那一页再跑一遍命令就行，每条命令和输出咱们都是原样贴的，您可以复现。

<ReferenceCard>
  <ReferenceItem
    id="1"
    author="Red Hat / newlib maintainers"
    title="The Red Hat newlib C Library Manual, System Calls"
    publisher="sourceware.org"
    chapter="System Calls / Definitions for OS interface"
    quotes="If some of these subroutines are not provided with your system—in the extreme case, if you are developing software for a “bare board” system, without an OS—you will at least need to provide do-nothing stubs (or subroutines with minimal functionality) to allow your programs to link with the subroutines in libc.a."
  />
  <ReferenceItem
    id="2"
    author="Free Software Foundation"
    title="GNU ld manual (Using LD)"
    publisher="FSF"
    chapter="The Location Counter"
    quotes="The special linker variable “dot” ‘.’ always contains the current output location counter."
  />
  <ReferenceItem
    id="3"
    author="Red Hat / newlib maintainers"
    title="The Red Hat newlib C Library Manual, Reentrant covers"
    publisher="sourceware.org"
    chapter="Reentrant covers for OS subroutines"
    quotes="Since the system subroutines are used by other library routines that require reentrancy, libc.a provides cover routines (for example, the reentrant version of fork is _fork_r)."
  />
  <ReferenceItem
    id="4"
    author="Red Hat / newlib maintainers"
    title="The Red Hat newlib C Library Manual, sbrk"
    publisher="sourceware.org"
    chapter="Definitions for OS interface / sbrk"
    quotes="if (heap_end + incr > stack_ptr) { write (1, “Heap and stack collision\n”, 25); abort (); }"
  />
  <ReferenceItem
    id="5"
    author="Free Software Foundation"
    title="GCC manual"
    publisher="FSF"
    chapter="-specs=FILE"
    quotes="Process FILE after the compiler reads in the standard ‘specs’ file, in order to override the defaults which the ‘gcc’ driver program uses when determining what switches to pass to ‘cc1’, ‘cc1plus’, ‘as’, ‘ld’, etc. More than one ‘-specs=FILE’ can be specified on the command line, and they are processed in order, from left to right."
  />
  <ReferenceItem
    id="6"
    author="Free Software Foundation"
    title="GNU ld manual (Using LD)"
    publisher="FSF"
    chapter="--start-group archives --end-group"
    quotes="The ARCHIVES should be a list of archive files.  They may be either explicit file names, or ‘-l’ options.  The specified archives are searched repeatedly until no new undefined references are created."
  />
</ReferenceCard>
