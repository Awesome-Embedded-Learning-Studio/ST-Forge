---
title: 编译选项落到 ELF 的哪里
description: 模板 CMakeLists 里的一长串选项各自动了 ELF 的哪一部分，去掉会怎样，咱们在本机把同一份源码编了几遍，用真实数字逐项对出来。
chapter: 6
order: 3
tags:
  - toolchain
  - build
difficulty: intermediate
---

上一页咱们在[目标文件里的节与符号](./02-sections-and-symbols)的结尾预告过，说咱们要把模板里那几排编译选项逐个打开关掉，看 ELF 各处起什么变化。[四步流水线](./01-four-steps)的命令后面跟着一长串选项，它们各自动了 ELF 的哪里，少了一个又会怎样，本页咱们就把这两问逐项对给您看，出处咱们备得齐齐的，手册的给条目，实验的给输出。

模板里管选项的地方有两处，咱们一处一处看。头一处是 `add_compile_options` 的地盘，它管所有源文件怎么编。第二处是 `target_link_options` 的地盘，它管最后怎么连，原文咱们原样贴在下面：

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

`-Wall` 与 `-Wextra` 干的是警告的活，不过它们不产生任何 ELF 内容，咱们跳过。剩下的咱们一个一个看。

## -mcpu 与 -mthumb：决定生成哪种指令

GCC 手册的 ARM Options 一节写明，`-mcpu=NAME` 让编译器从处理器名推出目标架构（等价于定了 `-march`）与调优目标（等价于定了 `-mtune`），您给它 `cortex-m3`，编译器其实就知道能发哪些指令、按哪套代价模型挑指令<RefLink id="1" preview="GCC manual, ARM Options, -mcpu=NAME" />。`-mthumb` 则在 ARM 与 Thumb 两种指令集里选了 Thumb<RefLink id="2" preview="GCC manual, ARM Options, -mthumb" />。

咱们手里的 Cortex-M3 只认 Thumb，您从 Armv7-M 架构手册的 A2.3.3 节能读到原话 Armv7-M only executes Thumb instructions，而处理器始终处在 Thumb 状态<RefLink id="3" preview="Armv7-M ARM, DDI 0403E.e, A2.3.3 Execution state support" />。所以咱们可以直说，下面的选项少掉任何一个，编出来的东西都可能烧不进、跑不起来。

空口说没分量的，咱们拿一个最小的 `mini.c` 编了两份，带 `-mthumb` 的与不带的。

```bash
cd .dsh/rewrite/scratch/03-where-options-land
echo 'int f(int a,int b){return a+b;} int main(void){return f(2,3);}' > mini.c
arm-none-eabi-gcc -mthumb mini.c -c -o mini_thumb.o
arm-none-eabi-gcc mini.c -c -o mini_arm.o
arm-none-eabi-objdump -d mini_arm.o
```

不带 `-mthumb` 的反汇编里全是 32 位指令，机器码以 `e` 开头的就是 ARM 指令集的编码，咱们一眼就能认出来：

```output
mini_arm.o:     file format elf32-littlearm


Disassembly of section .text:

00000000 <f>:
   0:	e52db004 	push	{fp}		@ (str fp, [sp, #-4]!)
   4:	e28db000 	add	fp, sp, #0
   8:	e24dd00c 	sub	sp, sp, #12
   c:	e50b0008 	str	r0, [fp, #-8]
  10:	e50b100c 	str	r1, [fp, #-12]
  14:	e51b2008 	ldr	r2, [fp, #-8]
  18:	e51b3008 	ldr	r3, [fp, #-12]
  1c:	e0823003 	add	r3, r2, r3
  20:	e1a00003 	mov	r0, r3
  24:	e28bd000 	add	sp, fp, #0
  28:	e49db004 	pop	{fp}		@ (ldr fp, [sp], #4)
  2c:	e12fff1e 	bx	lr

00000030 <main>:
  30:	e92d4800 	push	{fp, lr}
  34:	e28db004 	add	fp, sp, #4
  38:	e3a01003 	mov	r1, #3
  3c:	e3a00002 	mov	r0, #2
  40:	ebfffffe 	bl	0 <f>
  44:	e1a03000 	mov	r3, r0
  48:	e1a00003 	mov	r0, r3
  4c:	e24bd004 	sub	sp, fp, #4
  50:	e8bd4800 	pop	{fp, lr}
  54:	e12fff1e 	bx	lr
```

换了 `-mthumb` 以后呢，输出的指令全是 16 位 Thumb 编码，`push` 写成了 `b580`，您在下面能对上：

```output
mini_thumb.o:     file format elf32-littlearm


Disassembly of section .text:

00000000 <f>:
   0:	b580      	push	{r7, lr}
   2:	b082      	sub	sp, #8
   4:	af00      	add	r7, sp, #0
   6:	6078      	str	r0, [r7, #4]
   8:	6039      	str	r1, [r7, #0]
   a:	687a      	ldr	r2, [r7, #4]
   c:	683b      	ldr	r3, [r7, #0]
   e:	18d3      	adds	r3, r2, r3
  10:	0018      	movs	r0, r3
  12:	46bd      	mov	sp, r7
  14:	b002      	add	sp, #8
  16:	bc80      	pop	{r7}
  18:	bc02      	pop	{r1}
  1a:	4708      	bx	r1

0000001c <main>:
  1c:	b580      	push	{r7, lr}
  1e:	af00      	add	r7, sp, #0
  20:	2103      	movs	r1, #3
  22:	2002      	movs	r0, #2
  24:	f7ff fffe 	bl	0 <f>
  28:	0003      	movs	r3, r0
  2a:	0018      	movs	r0, r3
  2c:	46bd      	mov	sp, r7
  2e:	bc80      	pop	{r7}
  30:	bc02      	pop	{r1}
  32:	4708      	bx	r1
```

ARM 指令在 Cortex-M3 上一条都执行不了，所以 `mini_arm.o` 对咱们的板子来说是废件。`-mcpu` 的作用还能从 ELF 的属性段里读出来，`readelf -A` 打印的构建属性记录着编译器认定代码给谁用，咱们再编一份来对照：

```bash
arm-none-eabi-gcc -mcpu=cortex-m3 -mthumb mini.c -c -o mini_m3.o
arm-none-eabi-readelf -A mini_thumb.o
arm-none-eabi-readelf -A mini_m3.o
```

咱们不给 `-mcpu` 时，编译器退回很老的默认值，连 ARM 指令都放行了：

```output
Tag_CPU_name: "4T"
Tag_CPU_arch: v4T
Tag_ARM_ISA_use: Yes
Tag_THUMB_ISA_use: Thumb-1
```

您补上 `-mcpu=cortex-m3` 之后，属性变了，您往下看：

```output
Tag_CPU_name: "7-M"
Tag_CPU_arch: v7
Tag_CPU_arch_profile: Microcontroller
Tag_THUMB_ISA_use: Thumb-2
```

`v4T` 是 ARM7TDMI 年代的架构，它不含 Thumb-2 的指令。`-mcpu=cortex-m3` 把属性改到了 v7 加 Microcontroller 档，只许发 Thumb-2 的指令。链接器检查各目标文件属性是否兼容时用的就是它们，属性对不上的库混进来，到了链接阶段就会报错，您以后拼第三方库时会遇上。

## -O2：同一份源码，编出来的代码量不一样

优化级别的取舍在 GCC 手册 Optimize Options 一节：`-O0` 或不指定 `-O` 时绝大多数优化关闭，`-O2` 打开几乎所有不以空间换时间的优化<RefLink id="4" preview="GCC manual, Optimize Options, -O0 与 -O2" />。它改的是 `.text` 里指令的数量与形状，节名与符号的结构不动，咱们下面的实验里能亲眼看到。

咱们把模板完整编了第二遍。做法是咱们把整个模板复制到 scratch 目录的 `tpl` 文件夹里，改动只落在副本的 CMakeLists 上：`tpl/O0` 只把 `add_compile_options` 里的 `-O2` 换成 `-O0`，别的字咱们一个没动。构建类型咱们传的是 `-DCMAKE_BUILD_TYPE=None`，因为 CMake 的 RelWithDebInfo 会自带 `-O2 -g`，不改它的话手改的 `-O0` 就被盖掉了，`-g` 的干扰也被一并摘走：

```bash
cmake -S tpl/O0 -B build-O0 -DCMAKE_BUILD_TYPE=None
cmake --build build-O0 -j4
arm-none-eabi-size --format=berkeley build-O0/STM32F1.elf build-orig/STM32F1.elf
```

对比的基准是 `build-orig`，它就是黄金模板原样编出来的固件，咱们给它传的构建类型与黄金模板一致（下一小节交代），早就编好放在 scratch 目录里了。

```output
   text	   data	    bss	    dec	    hex	filename
   4286	      9	      4	   4299	   10cb	build-O0/STM32F1.elf
   3012	     12	      4	   3028	    bd4	build-orig/STM32F1.elf
```

源码一模一样的前提下，关掉优化让 `.text` 多出了 1274 字节，咱们的 Flash 只有 64 KB，功能再多一点咱们就装不下了。`text` 一列合计了 `.text` 与 `.rodata` 等只读内容，`data`、`bss` 分别是有初值与无初值的可写数据，名字您在上一页都见过。另外咱们数了两个 ELF 里函数符号的个数，用的命令是 `arm-none-eabi-nm … | grep -cE ' [Tt] '`，数的是 nm 输出里类型标记为 `T`（全局函数）与 `t`（编译单元内部的局部函数）的两类：`-O0` 留下了 37 个，`-O2` 只剩下了 31 个，因为优化把一些小函数内联进了调用点，符号随之消失了。

## -ffunction-sections、-fdata-sections 与 --gc-sections：一函数一节，用不到的删掉

三个选项是一伙的，前两个干编译期的活，第三个干链接期的活，咱们按分工来看。GCC 手册 Optimize Options 一节对前两个的说明是：把每个函数、每个数据项分别放进输出文件里自己的节，节名取的是函数名或变量名，再配合链接器的 `--gc-sections`，能编出更小的静态链接可执行文件<RefLink id="5" preview="GCC manual, Optimize Options, -ffunction-sections 与 -fdata-sections" />。binutils 的 ld 手册对第三个的说明是：启用未使用输入节的垃圾收集，链接器从入口符号所在的节出发，顺着重定位递归标记用到的节，没被标记的统统丢掉<RefLink id="6" preview="binutils ld manual, --gc-sections" />。

为什么需要前两个？咱们看默认行为就明白：编译器把一个目标文件的所有函数合并进一个 `.text` 节，而链接器删东西的最小单位是节，有一个函数被引用到了，咱们就只好把整节留下。函数各自占了一节之后，链接器才有了逐个函数挑选的自由，咱们要的正是它。

咱们把模板编了第三遍和第四遍：`tpl/orig` 是模板的原样副本，咱们编出的 `build-orig` 与黄金模板一样传 `-DCMAKE_BUILD_TYPE=RelWithDebInfo`，把 `-O2 -g` 都带上了。`tpl/nogc` 在原样副本上删去了 `-ffunction-sections`、`-fdata-sections` 与 `-Wl,--gc-sections` 三个选项，编出的 `build-nogc` 构建类型也是 RelWithDebInfo。改动的范围咱们交代清楚：编译选项之外还动了一处，就是副本里的链接脚本，FLASH 的长度被咱们放宽了，原因看完下面的报错您就明白，其余的文件咱们一字未动。不带选项的那次链接，第一次跑就失败了：

```output
/usr/arm-none-eabi/bin/ld: STM32F1.elf section `.text' will not fit in region `FLASH'
/usr/arm-none-eabi/bin/ld: region `FLASH' overflowed by 20658 bytes
collect2: error: ld returned 1 exit status
```

64 KB 的 FLASH 装不下它，超出了 20658 字节。为了把数字拿到手，咱们把 `tpl/nogc/firmware/STM32F103C8TX_FLASH.ld` 里的 `LENGTH = 64K` 改成了 `LENGTH = 256K`，就是上面交代过的链接脚本改动，然后把两个 ELF 放在一起比了比：

```bash
arm-none-eabi-size --format=berkeley build-orig/STM32F1.elf build-nogc/STM32F1.elf
```

```output
   text	   data	    bss	    dec	    hex	filename
   3012	     12	      4	   3028	    bd4	build-orig/STM32F1.elf
  86182	     12	     40	  86234	  150da	build-nogc/STM32F1.elf
```

咱们一算差距，有 83 KB 出头了。模板的 `main.c` 只用了 GPIO，可是 CMakeLists 用通配符把整个 HAL 目录上百个源文件全编了进来，`HAL_UART_Init`、`HAL_CAN_Init` 这些函数咱们根本没调用，却被算进了 `text`。您可能要问，带选项的那次它们去哪了？链接生成的 map 文件开头有一段 Discarded input sections，里面密密麻麻全是被丢掉的输入节，咱们粗粗数了一下，上千条是有的，咱们在其中找到了 `HAL_SPI_Init`：

```output
.text.HAL_SPI_Init
                0x00000000       0xdc CMakeFiles/STM32F1.elf.dir/.../stm32f1xx_hal_spi.c.obj
```

节名 `.text.HAL_SPI_Init` 正是 `-ffunction-sections` 起的名字，咱们一眼就能对上。接着用 `nm` 数两个 ELF 里的全局函数符号：

```bash
arm-none-eabi-nm build-orig/STM32F1.elf | grep " T " | wc -l
arm-none-eabi-nm build-nogc/STM32F1.elf | grep " T " | wc -l
```

```output
20
531
```

原样的固件里只剩下了 20 个全局函数，黄金模板 [从复位到 main](../../05-boot-and-clock/01-from-reset-to-main/) 几页里反汇编见过的正是他们。依赖关系咱们也交代清楚：`--gc-sections` 保住的起点是入口符号，ld 手册写明入口所在的节永远保留，而链接器再从那里顺着引用往外扩散<RefLink id="6" />。启动文件里的 `Reset_Handler` 活了下来，因为链接脚本的 `ENTRY` 命令把它定成了入口。

链接选项里还挂了一个 `-flto`，咱们也交代清楚。LTO 指的是链接期优化，编译的时候把中间表示存进了目标文件，链接的时候再把它们放在一起优化，咱们知道它同样能删代码，删的单位比节更细。咱们没把它当变量来对比，咱们的三份实验固件都带着它，所以上面的数字是整组选项合出来的。

## -g：调过试的固件里 debug 节从哪来

您在 `add_compile_options` 里找不到 `-g`。它来自咱们构建时传的 `-DCMAKE_BUILD_TYPE=RelWithDebInfo`，CMake 对该构建类型的默认编译参数是 `-O2 -g`。GCC 手册的 Debugging Options 一节说明，`-g` 产生操作系统原生格式（咱们的工具链上是 DWARF）的调试信息，GDB 拿它把机器码对应回源码的行号<RefLink id="7" preview="GCC manual, Debugging Options, -g" />。

调试信息有自己的住处，它们单独成了节，咱们在黄金模板固件里读到下面九节：

::: details 完整的 debug 节清单（readelf -S）
```output
  [ 5] .debug_info       PROGBITS        00000000 00200c 002f7a 00      0   0  1
  [ 6] .debug_abbrev     PROGBITS        00000000 004f86 0010f5 00      0   0  1
  [ 7] .debug_aranges    PROGBITS        00000000 006080 000330 00      0   0  8
  [ 8] .debug_rnglists   PROGBITS        00000000 0063b0 00031c 00      0   0  1
  [ 9] .debug_line       PROGBITS        00000000 0066cc 002d25 00      0   0  1
 [10] .debug_str        PROGBITS        00000000 0093f1 001580 01  MS  0   0  1
 [13] .debug_frame      PROGBITS        00000000 00a9d8 000638 00      0   0  4
 [14] .debug_loclists   PROGBITS        00000000 00b010 001015 00      0   0  1
 [15] .debug_line_str   PROGBITS        00000000 00c025 0000c4 01  MS  0   0  1
```
:::

咱们按十六进制把九节的 Size 加了一遍，合计就有了 41073 字节，四万出头了，可是 `size` 报的 `text` 里没有它们，因为 `size` 只统计可加载的节。烧进 Flash 的 `.bin` 也没有它们，构建后处理的时候 `objcopy -O binary` 只搬可加载内容。同一个固件 ELF 文件很大而 `.bin` 很小，原因咱们在这里给您交了底。

## 一张表收拢

| 选项 | 动 ELF 的哪里 | 去掉会怎样 |
| --- | --- | --- |
| `-mcpu=cortex-m3` | 构建属性里的架构标签，指令集许可范围 | 退回 v4T 默认值，可能发出 M3 不认的指令 |
| `-mthumb` | `.text` 的指令编码 | 生成 ARM 指令，M3 一条都执行不了 |
| `-O2` | `.text` 的指令数量与形状 | 本例 `.text` 从 3012 字节涨到 4286 字节 |
| `-ffunction-sections`、`-fdata-sections` | 把 `.text` 分成每函数一节 | 链接器失去逐函数挑选的资格 |
| `-Wl,--gc-sections` | 从 ELF 里删掉没用到的节 | 本例超出 64 KB FLASH，20658 字节装不下 |
| `-g`（构建类型带入） | 新增 `.debug_*` 各节 | 调试器对不上源码，`.bin` 大小不受影响 |

## 全章自检

从 C 到 ELF 一节咱们走到了出口，验证范围该给您列清楚。四步流水线与节、符号的讲解以本机工具链的真跑输出为准，命令与输出咱们都原样贴过。本页全部数字来自 scratch 目录里三份真编译的固件（build-O0、build-orig、build-nogc），`-mthumb` 与 `-mcpu` 的对比来自三份单文件目标，黄金模板固件的 size 与带选项的固件完全一致，3012、12、4 的读数，咱们合计了一下是 3028。手册依据是 GCC 手册、binutils ld 手册的条目，加 Armv7-M 架构手册的 A2.3.3 节。整节都发生在咱们开发它的电脑上，咱们没碰开发板，所以本页没有留实验槽位，本章烧板子才能看的槽位留在[四步流水线](./01-four-steps)的链接段后面，真板接到手咱们回来填。下一节咱们进链接脚本与 map 文件，Discarded input sections 在 map 里怎么读、链接脚本怎么写，下一章咱们展开，[链接脚本与 map 文件那一章的导览页](../02-linker-script-and-map/)已经立在章目录里了。

<ReferenceCard>
  <ReferenceItem
    id="1"
    author="Free Software Foundation"
    title="GCC manual, ARM Options"
    chapter="-mcpu=NAME"
    quotes="This specifies the name of the target ARM processor. GCC uses this name to derive the name of the target ARM architecture (as if specified by -march) and the ARM processor type for which to tune for performance (as if specified by -mtune)."
  />
  <ReferenceItem
    id="2"
    author="Free Software Foundation"
    title="GCC manual, ARM Options"
    chapter="-mthumb"
    quotes="Select between generating code that executes in ARM and Thumb states."
  />
  <ReferenceItem
    id="3"
    author="Arm Limited"
    title="Armv7-M Architecture Reference Manual, ARM DDI 0403E.e"
    publisher="Arm"
    year="2015"
    chapter="A2.3.3 Execution state support"
    quotes="Armv7-M only executes Thumb instructions, and therefore always executes instructions in Thumb state."
  />
  <ReferenceItem
    id="4"
    author="Free Software Foundation"
    title="GCC manual, Optimize Options"
    chapter="-O0 与 -O2"
    quotes="Most optimizations are completely disabled at -O0 or if an -O level is not set on the command line"
  />
  <ReferenceItem
    id="5"
    author="Free Software Foundation"
    title="GCC manual, Optimize Options"
    chapter="-ffunction-sections 与 -fdata-sections"
    quotes="Place each function or data item into its own section in the output file if the target supports arbitrary sections."
  />
  <ReferenceItem
    id="6"
    author="Free Software Foundation"
    title="binutils ld manual"
    chapter="--gc-sections"
    quotes="Enable garbage collection of unused input sections. || --gc-sections decides which input sections are used by examining symbols and relocations. The section containing the entry symbol and all sections containing symbols undefined on the command-line will be kept."
  />
  <ReferenceItem
    id="7"
    author="Free Software Foundation"
    title="GCC manual, Debugging Options"
    chapter="-g"
    quotes="Produce debugging information in the operating system's native format (stabs, COFF, XCOFF, or DWARF). GDB can work with this debugging information."
  />
</ReferenceCard>
