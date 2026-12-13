---
title: 读 map 文件与内存预算
description: 咱们兑现内存系统一章留的话，学会查 map 文件，拿黄金模板固件把 20 KB SRAM 和 64 KB Flash 的占用各算一遍并与 size 对上，再看 ST 官方脚本怎样把堆和栈变成链接期的检查。
chapter: 6
order: 3
tags:
  - toolchain
  - linker
difficulty: intermediate
---

# 读 map 文件与内存预算

[上一页](./02-placing-sections)收尾的时候留了一个尾巴，说链接完成之后自动生成的 map 文件里，还留着一张内存预算表等着咱们。这一页咱们把它翻开，您关心的三个问题都在里面，map 文件的来路与读法，20 KB 的 SRAM 和 64 KB 的 Flash 还剩多少，栈和堆在内存里占的是哪块位置。[内存物理那一章讲 SRAM 的那一页](../../03-memory/03-memory-physics/04-sram)留过一句话，说 uwTickFreq 住在 0x20000004 的落点在 map 文件里查得到，等的就是这一页，咱们当场兑现。

## map 文件是链接器亲手写的清单

它的来路咱们从 CMakeLists.txt 里看，模板工程里的链接选项一共九行，最后两行管着清单的生成，咱们原样摘出来：

```cmake
    -Wl,--gc-sections
    -Wl,-Map=${PROJECT_NAME}.map
```

`-Wl,` 前面的意思是，把逗号后面的选项转交给链接器，所以真正干活的是 ld 的 `-Map=` 选项，它让链接器把链接的全过程写进一个文本文件。ld 的手册里，`-M` 或 `--print-map` 是同一个功能的命令行写法，作用是把链接清单打到标准输出给您看，`-Map=文件` 只是把去处换成了您指定的文件。手册列了清单会包含的内容<RefLink id="1" preview="GNU ld 手册，-M / --print-map 条目" />，对象文件被摆进了内存的哪些位置，公共符号（COMMON）是怎么分配的，哪些静态库的成员被拽进了链接、拽进它们的是哪个符号，每个符号又被赋了什么值。
黄金模板固件的构建产物在 `.dsh/rewrite/firmware/build/` 里，`STM32F1.map` 就是清单的正文，两千七百多行的篇幅，咱们这一页的数字全部从它里面来。

## 清单的三块结构

map 文件从头到尾分成了几大块，咱们拿真实片段一块一块地认。

开头的一段报告静态库的取舍。咱们链接时给了 `-specs=nano.specs`，newlib-nano 是精简版的 C 库，被用到的成员才会进固件。map 文件在 Archive member included 一节里记的是这样的事，为了满足 system.c 调用的 memset，库里 `libg_nano.a` 的成员 `libc_a-memset.o` 被拽了进来。没被用到的几百个库成员，您在固件里一个都找不到。

再往下的段落，是被丢弃的输入段。上一页讲过 `--gc-sections` 会把没被引用的段丢掉，丢掉的是谁，map 文件全给您列着。手册给这类清单单独留了个叫 `--print-map-discarded` 的选项，选项是默认开着的，所以文件开头就有这一段<RefLink id="1" />。咱们摘一行看看，连 HAL 里没被调用的函数都记着：

```text
Discarded input sections

 .text.HAL_SuspendTick
                0x00000000       0x10 ……/Drivers/STM32F1xx_HAL_Driver/Src/stm32f1xx_hal.c.obj
```

HAL 里管暂停节拍的函数咱们没用到，16 字节整个被 `--gc-sections` 丢掉了。固件能这么小，这个选项的功劳占一半。

清单里最要紧的是段表，表的前头是 MEMORY 登记表，把咱们链接脚本里的登记原样誊了一遍：

```text
Memory Configuration

Name             Origin             Length             Attributes
RAM              0x20000000         0x00005000         xrw
FLASH            0x08000000         0x00010000         xr
*default*        0x00000000         0xffffffff
```

0x00005000 换算过来是 20 KB 的 SRAM，0x00010000 对应的是 64 KB，跟脚本里写的两个 LENGTH 一字不差。您往下的段表里看，每个输出段占的是一行，格式是段名、运行地址、大小。`.data` 那行里多了一样东西，咱们上一页算过的装载地址就写在里面（摘录做了节选，没被正文引用的条目省掉了）：

```text
.data           0x20000000        0xc load address 0x08000bc4
 .data.uwTickFreq
                0x20000004        0x1 CMakeFiles/STM32F1.elf.dir/home/charliechen/ST-forge/.dsh/rewrite/third_party/STM32CubeF1/Drivers/STM32F1xx_HAL_Driver/Src/stm32f1xx_hal.c.obj
                0x20000004                uwTickFreq
 *fill*         0x20000005        0x3 

.bss            0x2000000c        0x4 load address 0x08000bd0
                0x20000010                        _ebss = .
```

`load address 0x08000bc4` 就是上一页 `LOADADDR(.data)` 算出来的数。uwTickFreq 落在 0x20000004 的位置上，后面跟的 `*fill* 0x3` 是链接器垫的对齐填充，为了让下一个四字节变量 uwTickPrio 摆得齐整。[内存物理那章留话的那一页](../../03-memory/03-memory-physics/04-sram)说的就是这个落点，您现在拿到了它的完整上下文，连垫了几个字节都看得见。

文件的结尾还有一大段 `.debug_info`、`.debug_line` 之类的调试段，它们的运行地址全是 0x00000000。这些段是不进 Flash 的，住的地方是 ELF 文件，是给调试器用的，数内存占用的时候，咱们要把它们排除在外。

## 拿脚本把两块内存的占用算出来

段的摆法看清了，算占用就是把 Flash 区间和 SRAM 区间里每段的大小加起来。笔者把这个加法写成了小脚本，放在 `.dsh/rewrite/scratch/03-reading-the-map/budget.py` 的路径下，判据也写在了注释里，只统计地址落在 Flash 64 KB 或 SRAM 20 KB 区间内的输出段，调试段是排除在外的：

```python
# 完整脚本在 .dsh/rewrite/scratch/03-reading-the-map/budget.py，这里是判据。
# 输出段行：行首是 .名字，后面跟十六进制地址和大小
outsec = re.compile(r"^(\.[A-Za-z0-9_.]+)\s+(0x[0-9a-fA-F]+)\s+(0x[0-9a-fA-F]+)\s*$")
# 带 load address 的行（.data 这类 VMA 与 LMA 分离的段）
load_re = re.compile(r"^(\.[A-Za-z0-9_.]+)\s+(0x[0-9a-fA-F]+)\s+(0x[0-9a-fA-F]+)\s+load address (0x[0-9a-fA-F]+)")
# ……中间的逐行匹配与归类省略，完整逻辑见 scratch 里的脚本……
# 归类判据：地址落在 Flash 64 KB 或 SRAM 20 KB 区间内才计入，.debug_* 一类调试段排除。
# .data 的 VMA 在 RAM 但镜像也在 Flash，最后把它的装载镜像补进 Flash 合计。
```

咱们跑一遍它，输出的内容贴在下面（节选，正文用不到的零字节杂段省掉了）：

```bash
python3 .dsh/rewrite/scratch/03-reading-the-map/budget.py .dsh/rewrite/firmware/build/STM32F1.map
```

```output
Flash 输出段：
  .isr_vector       268 字节
  .text            2744 字节
  （.glue_7 等 9 个零字节的链接杂段从略）
  合计 3012 字节 / 65536 字节，剩 62524 字节
  另有 .data 的装载镜像 12 字节，装在 0x08000bc4
Flash 实际占用（含 .data 镜像）：3024 字节，剩 62512 字节，末字节地址 0x08000bcf
SRAM 输出段：
  .data              12 字节
  .bss                4 字节
  合计 16 字节 / 20480 字节，剩 20464 字节
```

跟工具的对数，咱们这么对。模板工程构建完了会自动跑一遍 size，咱们再拿探针脚本手动跑一次：

```bash
.dsh/rewrite/tools/firmware_probe.sh size --format=berkeley
```

```output
   text	   data	    bss	    dec	    hex	filename
   3012	     12	      4	   3028	    bd4	/home/charliechen/ST-forge/.dsh/rewrite/firmware/build/STM32F1.elf
```

两边的数严丝合缝。text 列的 3012 等于 `.isr_vector` 的 268 加 `.text` 的 2744，data 列的 12 就是 `.data`，bss 列的 4 就是 `.bss`。size 的三个数看的是运行视角，Flash 里实际躺着的还要加上 `.data` 的镜像，3012 加 12 得的是 3024，十六进制正是输出末尾 hex 列那个 bd4 的前一段 0xbd0，末字节地址 0x08000bcf，跟[内存物理那章算 Flash 页数的那一页](../../03-memory/03-memory-physics/01-flash-terrain)自己算出来的口径一模一样。上面的表咱们这里再誊一遍，这是您往后查预算最常用的一张：

| 视角 | 算式 | 结果 |
| --- | --- | --- |
| Flash 占用 | text 3012 加 data 镜像 12 | 3024 字节，剩 62512 字节 |
| SRAM 占用 | data 12 加 bss 4 | 16 字节，剩 20464 字节 |
| size 的 dec 列 | text 加 data 加 bss | 3028 字节 |

dec 列的 3028，哪一块内存的实际占用都不是，它是两个视角加起来的和。您拿它当 Flash 的大小去判断放不放得下，就把 SRAM 的份也数进去了，所以判断 Flash，咱们用 text 加 data，判断 SRAM 的时候咱们用 data 加 bss，这样的口径您拿去就能用。

```mermaid
flowchart LR
    subgraph FLASH[Flash 64 KB，0x08000000 起]
        A0[.isr_vector<br>268 字节] --> A1[.text<br>2744 字节] --> A2[.data 镜像<br>12 字节<br>到 0x08000bcf] --> A3[空闲<br>62512 字节]
    end
    subgraph SRAM[SRAM 20 KB，0x20000000 起]
        B0[.data<br>12 字节] --> B1[.bss<br>4 字节，到 0x20000010] --> B2[空闲<br>20464 字节] --> B3[栈顶 _estack<br>0x20005000]
    end
    A2 -. 启动时搬 . -. B0
```

## 栈住顶上，堆没有人管

内存预算表里找不到的有两样，数来数去就缺栈和堆了。map 文件里没有它们的段，因为咱们的模板链接脚本压根没有为它们安排段。上一页抄过脚本第 8 行的 `_estack = ORIGIN(RAM) + LENGTH(RAM)`，栈的位置全靠一个符号定的，咱们拿 nm（binutils 里列符号表的工具）验一下：

```bash
.dsh/rewrite/tools/firmware_probe.sh nm | grep -E "_estack|_sidata|_sdata|_edata|_sbss|_ebss"
```

```output
20000010 B _ebss
2000000c D _edata
20005000 R _estack
2000000c B _sbss
20000000 D _sdata
08000bc4 A _sidata
```

`_estack` 落在 0x20005000 的位置，正好是 SRAM 的末字节再往上一位。栈是从顶上往低处长下去的，方向是架构定下来的，Armv7-M 架构手册写明这颗核用的是满递减栈（full-descending stack），压栈的时候，硬件减了栈指针才写数据<RefLink id="2" preview="DDI 0403E.e，B1.5.6 Exception entry behavior" />。复位的时候，硬件从向量表第 0 项把 `_estack` 装进了 SP，这一段[启动一章逐行读启动文件的那一页](../../05-boot-and-clock/01-from-reset-to-main/03-read-the-startup-file)已经带您对过数。

所以模板固件的真实栈况，咱们这么看，栈往低处能长到哪儿去的这件事，是没人规定的，最远的一路可以长到 0x20000010（也就是 `_ebss`），碰到 .bss 才算到了头，中间的 20464 字节全是它的活动空间。变量只有 16 字节的量，代码也只有三千字节上下的规模，栈满打满算是用不到这么远的，这就是它的真实处境。

堆的情况更干脆，它是没有的。咱们的模板脚本没有任何堆段，固件也没有调用 malloc 的地方，所以没有谁需要给它留位置。可是 malloc 这样的东西，您往后写业务迟早要碰，真的用上了、又没人给它数过地，它会往哪儿长就成了悬案。ST 的官方例程脚本给了一个正面的答案，咱们翻出来给您看，路径是 third_party 下的 `STM32CubeF1/Projects/STM32F103RB-Nucleo/Examples/I2C/I2C_TwoBoards_ComDMA/SW4STM32/STM32F103RB_Nucleo/STM32F103VBIx_FLASH.ld`。咱们数过，I2C 目录下其实一共有六个例程，咱们把它们逐个比过 md5，咱们看到脚本内容一个字都不差，您随便看哪一个都行。咱们顺带核对了一处错位（脚本文件名叫 VBIx，板子其实是 RB），咱们照 ST 例程包的原样引用就好。看它的第 32 到 33 行：

```text
_estack = 0x20005000;    /* end of RAM */
/* Generate a link error if heap and stack don't fit into RAM */
_Min_Heap_Size = 0x200;      /* required amount of heap  */
_Min_Stack_Size = 0x400; /* required amount of stack */
```

同一份脚本的第 140 到 148 行里，两个数被填进了一个专门的段，咱们看：

```ld
  ._user_heap_stack :
  {
    . = ALIGN(8);
    PROVIDE ( end = . );
    PROVIDE ( _end = . );
    . = . + _Min_Heap_Size;
    . = . + _Min_Stack_Size;
    . = ALIGN(8);
  } >RAM
```

段里没有分配任何变量的语句，它纯粹是把位置计数器往前推的。咱们把两个数当场加一遍，0x200 加 0x400 得的是 0x600，咱们看到堆占了前面的 0x200 字节，栈在它后面接着占了 0x400 字节，推完之后的段得塞得进 RAM 区，塞不进去的话链接就报错。注释里那句 generate a link error if heap and stack don't fit into RAM 说的是大白话，它是一条链接期的算术检查，查您声明的堆和栈加起来放不放得下。

笔者把这套做法搬进了变体脚本试了一遍。笔者把模板脚本复制到了 `.dsh/rewrite/scratch/03-reading-the-map/heapstack.ld`，加上两个符号和堆栈的段，数值用官方的 0x200 和 0x400，对象文件直接复用 build 里编好的，链接的命令和产物如下（在 `.dsh/rewrite/firmware/build/CMakeFiles/STM32F1.elf.dir` 的目录下执行，脚本路径写的是仓库根下的相对路径）：

```bash
arm-none-eabi-gcc -mcpu=cortex-m3 -mthumb -flto \
  -T /home/charliechen/ST-forge/.dsh/rewrite/scratch/03-reading-the-map/heapstack.ld \
  -nostartfiles -specs=nano.specs -specs=nosys.specs \
  -Wl,--gc-sections -Wl,-Map=/home/charliechen/ST-forge/.dsh/rewrite/scratch/03-reading-the-map/build/heapstack.map \
  -o /home/charliechen/ST-forge/.dsh/rewrite/scratch/03-reading-the-map/build/heapstack.elf \
  $(find . -name '*.obj' | sort) \
  /usr/lib/gcc/arm-none-eabi/16.2.0/thumb/v7-m/nofp/libgcc.a \
  /usr/lib/gcc/arm-none-eabi/16.2.0/../../../../arm-none-eabi/lib/thumb/v7-m/nofp/libc_nano.a \
  /usr/lib/gcc/arm-none-eabi/16.2.0/../../../../arm-none-eabi/lib/thumb/v7-m/nofp/libnosys.a
arm-none-eabi-size --format=berkeley /home/charliechen/ST-forge/.dsh/rewrite/scratch/03-reading-the-map/build/heapstack.elf
```

```output
   text	   data	    bss	    dec	    hex	filename
   3012	     12	   1540	   4564	   11d4	/home/charliechen/ST-forge/.dsh/rewrite/scratch/03-reading-the-map/build/heapstack.elf
```

bss 列从 4 涨到了 1540，多出来的 1536 正是 0x200 加 0x400。变体 map 里的段是这样的，咱们看：

```text
._user_heap_stack
                0x20000010      0x600 load address 0x08000bd0
                0x20000010                        . = ALIGN (0x8)
                [!provide]                        PROVIDE (end = .)
                [!provide]                        PROVIDE (_end = .)
                0x20000210                        . = (. + _Min_Heap_Size)
 *fill*         0x20000010      0x200 
                0x20000610                        . = (. + _Min_Stack_Size)
 *fill*         0x20000210      0x400 
                0x20000610                        . = ALIGN (0x8)
```

咱们再看段的位置，从 `_ebss` 的 0x20000010 排起，0x600 字节走完了，收尾落在 0x20000610 的位置。定在这里的是 `end` 和 `_end`，它们是 newlib 的 malloc 向系统要内存时用的起点。摘录里的 `[!provide]` 是这一版 ld 的标记，凡是用 PROVIDE 定义的符号都带着它。它说的是这个符号只有真的被人引用时才落进固件，所以 `end` 的地址，咱们要看它下面那一行的位置计数器。两个 `*fill*` 也把段的性质说清了，0x200 和 0x400 是计数器推过去留下的空洞，里面是什么都没有的。

接着咱们把两个赋值调大，堆给了 0x4000，栈给了 0x1000，加起来的 0x5000 正好等于 SRAM 全量，而 bss 已经占了 16 字节。变体脚本 `heapstack-overflow.ld` 改掉的就是那两行赋值，咱们重跑同样的链接命令，报错是这样的：

```output
/usr/arm-none-eabi/bin/ld: /home/charliechen/ST-forge/.dsh/rewrite/scratch/03-reading-the-map/build/overflow.elf section `._user_heap_stack' will not fit in region `RAM'
/usr/arm-none-eabi/bin/ld: region `RAM' overflowed by 16 bytes
collect2: error: ld returned 1 exit status
```

报错说超了 16 字节，这笔差额咱们能对上，SRAM 里留给它的可用空间是 20480 减 16 等于 20464 字节，它要的 0x5000 是 20480 字节，差的就是 16。官方脚本要的就是这个效果，咱们把两个数给大了，它就把堆栈放不放得下的检查从运行期提前到了链接期，当场拦下咱们，不需要等到板子上跑崩了才找。

::: warning
上面说的检查只在链接期做算术，它不初始化任何的内存，也不在运行的时候拦人。咱们要认清它替咱们挡住的只有编译这一关：链接过了，只说明声明的堆和栈放得下，跑起来以后的栈，想长多长还是能长多长的，链接器是管不着的，也没有硬件替您报错，超出的部分会写进它下面的数据里。咱们等不来它的报警，那咱们只能在板上靠调试器读 MSP 当场抓，下面留的实验槽位就是干这个的，咱们故意把栈压穿一次，看 .bss 的读数会不会被改掉。
:::

::: details 实验记录（待补）
验证层：真板（咱们手里的 Blue Pill 开发板，用调试器读寄存器的读数就行）。
要观察什么：咱们在 main 里声明一个很大的局部数组把栈压低，再用调试器读 MSP 的读数和 .bss 末尾几个字节的值。
预期现象：咱们应当读到 MSP 从 0x20005000 明显下移，栈压过预留边界后 .bss 里的 uwTick 读数被改掉，理由是满递减栈的压栈顺序是减了 SP 才写数据。
手册依据：Arm DDI 0403E.e 的 B1.5.6 节写明满递减栈的压栈顺序，咱们引的原文在这一页上面。
记录：待填的模板，咱们还没在开发板上验证过。
:::

## 全章自检

这一章的四页走完了，咱们把验证过的和留着的分开交代一遍，也方便您回头挑着验。

[语法那一页](./01-linker-script-syntax)和[摆段那一页](./02-placing-sections)里的每个数字，两页的作者都在本机拿黄金模板固件真跑核过，`.data` 的装载地址 0x08000bc4，脚本、反汇编和 map 文件三处都给对了数。本页的核对记录，咱们摆在这里，Memory Configuration 和段表的片段、size 与 nm 的输出、python 脚本算出的占用、变体脚本的两个链接结果，全部是本机真实跑出来的，命令和输出的原文都贴在正文里了，`.dsh/rewrite/scratch/03-reading-the-map/` 的目录下也留着，您拿同样的命令应当跑出同样的数。

需要开发板才能看的现象，本页在栈溢出的讨论后面留了一个实验槽位，MSP 的下移和 .bss 被写穿，只有真板上的调试器看得到，咱们没验证过，读数也不会替它编出来的。往后的内容，运行时环境那一章（`tutorial/06-linking-and-runtime/03-c-runtime/`）的导览接着这一章往下讲，等下一章的 C 环境搭起来了，`_end` 就会被 malloc 真正用上了，堆的用法在那边接着讲。

<ReferenceCard>
  <ReferenceItem
    id="1"
    author="Free Software Foundation"
    title="GNU ld manual（GNU Binutils 2.47，本机 /usr/share/info/ld.info.gz，info ld 可查）"
    publisher="FSF"
    chapter="Command-line Options，-M / --print-map 与 --print-map-discarded 条目"
    quotes="A link map provides information about the link, including: Where object files are mapped into memory. || All archive members included in the link, with a mention of the symbol which caused the archive member to be brought in. || The values assigned to symbols."
  />
  <ReferenceItem
    id="2"
    author="Arm Limited"
    title="Armv7-M Architecture Reference Manual, ARM DDI 0403E.e"
    publisher="Arm"
    chapter="B1.5.6 Exception entry behavior"
    quotes="The Armv7-M architecture uses a full-descending stack, where: When pushing context, the hardware decrements the stack pointer to the end of the new stack frame before it stores data onto the stack."
  />
</ReferenceCard>
