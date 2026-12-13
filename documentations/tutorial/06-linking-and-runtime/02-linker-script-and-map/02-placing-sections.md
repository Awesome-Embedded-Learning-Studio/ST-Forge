---
title: 段的摆法与启动文件的对接
description: 咱们回答三个在语法页留下的问题，向量表为什么必须摆在 Flash 的最前面，.data 怎么同时拥有两个地址，下划线符号怎样把链接脚本和启动文件接在一起。全程拿黄金模板固件在本机真跑的输出对数。
chapter: 6
order: 2
tags:
  - toolchain
  - linker
difficulty: intermediate
---

# 段的摆法与启动文件的对接

[上一页咱们把 MEMORY 和 SECTIONS 的语法认了一遍](./01-linker-script-syntax)，词咱们认完了，可咱们手里还剩三个上一页只答了一半的问题。咱们得把头一个问题讲解明白，向量表凭什么必须摆在最前面，摆到别的位置会出什么事，上一页只给了一句断言，这一页咱们补手册的依据，再做个挪表的试验给您看。第二个问题咱们看 `.data` 段怎么同时拥有自己的两个地址，Flash 里的初值和 SRAM 里的变量各是谁，上一页只交代了脚本写法，这一页拿真跑的段表把两个地址各指给您。至于 `_sidata`、`_sdata`、`_estack` 这样的下划线符号，它们的定义在谁手里、又被谁使用，这是上一页没碰的新问题，咱们一并答掉。证据都在您手边，黄金模板固件咱们已经在本机编译好了，咱们对它跑 `readelf`、`objdump` 和 nm，真跑的输出会原样贴给您。

## 向量表为什么必须摆在最前

答案的根子在复位那一刻硬件做的两件事。PM0056（ST 给 Cortex-M3 内核写的编程手册）在讲寄存器的一节里写明，复位以后处理器把地址 0x00000000 处的那个字读进 MSP（主栈指针，C 代码跑函数调用时压栈用的 SP），再把 0x00000004 处的那个字读进 PC<RefLink id="1" preview="PM0056 Rev 7, 2.1 节：On reset, the processor loads the MSP with the value from address 0x00000000" />。咱们把话说得直白些，芯片睁眼做的头一件事，是从 0 地址开头的八个字节里取栈顶和入口，取到什么就用什么，它不检查读到的值，也不会来征求您的意见。

那 0 地址上住着谁？BOOT0 接地的时候，芯片把 Flash 的内容镜像到 0 地址开头的窗口里（[别名窗口那一页](../../03-memory/01-memory-map/03-boot-window)咱们讲过它的机关），所以硬件读的 0 地址，就是咱们 Flash 开头的八个字节。Armv7-M 架构手册给向量表定了格式，表里的第 0 个字是 SP_main（架构手册对主栈指针的叫法，就是前面刚说的 MSP）的复位值，从第 1 个字起依次排各异常的入口地址<RefLink id="2" preview="Armv7-M Architecture Reference Manual, B1.5.3 The vector table, Table B1-5" />。启动文件里向量表的写法跟手册给的格式一字不差，开头的两个 `.word` 正是 `_estack` 和 `Reset_Handler`：

```asm
g_pfnVectors:
  .word _estack
  .word Reset_Handler
```

这两行出自 ST 的启动文件 `startup_stm32f103xb.s`，咱们在本机对黄金模板固件跑了 nm，跑出来的真值咱们可以直接对号，`_estack` 的值是 0x20005000，`Reset_Handler` 的值是 0x080001d4。您回头核对向量表的头一个字，它存的 0x20005000 正好落在 SRAM 的末尾，链接脚本里 `_estack = ORIGIN(RAM) + LENGTH(RAM)` 算出来的正是这个数。向量表存的第二个字是 0x080001d4 加 1 的结果（Thumb 指令要求入口地址的最低位是 1），等下面把两个固件的头十六字节摆在一起时，您会在黄金模板的 bin 头里看到这个 0x080001d5。

有了这些依据垫底，向量表为什么必须摆在 Flash 的头一个位置就说清了。芯片只认 0x08000000 开头的八个字节当栈顶和入口，所以向量表必须住在那，链接脚本里它排在 SECTIONS 的第一个，从 FLASH 的 ORIGIN 起摆，落点就在 0x08000000 上了。[黄金模板那一章读链接脚本的一页](../../00-foundations/05-golden-template/03-linker-script)咱们提过 `KEEP` 的作用，这里咱们把手册依据也补给您，ld 手册讲垃圾回收的一节写明，用 `--gc-sections` 的时候，想保住没人引用的段，就得用 `KEEP()` 把它包起来了<RefLink id="3" preview="GNU ld manual, 3.6.4.4 Input Section and Garbage Collection" />。向量表恰恰是没人调用的段，硬件按地址取表，代码里找不到它的调用者，咱们不包 KEEP，链接器就会把它当垃圾扔掉了。

空口无凭的话咱们不说，试验这就做给您看。咱们把模板脚本复制了一份，把 `.text` 改成头一个摆出来的段，`.isr_vector` 挪到代码的后面，其余的行一字不动，脚本和试验脚本都放在 `.dsh/rewrite/scratch/02-placing-sections/` 下面了，您想复现照着跑就行：

```bash
cd .dsh/rewrite/scratch/02-placing-sections
./run-vector-not-first.sh
```

```output
Idx Name          Size      VMA       LMA       File off  Algn
  0 .text         00000af4  08000000  08000000  00001000  2**2
                  CONTENTS, ALLOC, LOAD, READONLY, CODE
  3 .isr_vector   0000010c  08000afc  08000afc  00001afc  2**0
                  CONTENTS, ALLOC, LOAD, READONLY, DATA
```

向量表真被挪到了 0x08000afc，0 地址开头让给了普通的代码。烧进去的固件会怎么样，咱们把两个固件的头十六个字节摆在您面前：

```output
---- 变体固件 bin 头 16 字节 ----
00000000: 10b5 054c 2378 33b9 044b 13b1 0448 aff3  ...L#x3..K...H..
---- 黄金模板 bin 头 16 字节 ----
00000000: 0050 0020 d501 0008 1d02 0008 1d02 0008  .P. ............
```

黄金模板的头两个字的字节序是倒着写的（咱们的芯片是小端），咱们倒回来读，得到的是 0x20005000 和 0x080001d5，栈顶和入口都在它们该在的位置上。变体固件的头两个字是 `10b5 054c`，那是一段 Thumb 指令的机器码（`b510` 反汇编出来是 `push {r4, lr}`），芯片复位的时候会把这段代码当栈顶装进 MSP，把后面的字当入口装进 PC，MSP 指着 Flash 里一段只读的字节，第一条压栈指令一执行就要写 Flash 里的数据，Flash 又是写不进去的，程序当场就死了。

::: details 实验记录（待补）
验证层：真板（咱们手里的 Blue Pill，咱们用 ST-Link 把两个固件分别烧上去对比）。
要观察什么：咱们把变体固件烧进开发板按复位，再用调试器读 MSP 和 PC 的值，跟烧黄金模板时的读数比一比。
预期现象：咱们预期能看到 MSP 指向 0x0800 开头的 Flash 地址而不是 0x20005000，PC 停在一个不是 Reset_Handler 的地址上，依据是手册里复位装载 MSP 和 PC 的两条。
手册依据：PM0056 Rev 7 的 2.1 节，写明复位时从 0x00000000 的位置装 MSP，再从 0x00000004 的位置装 PC。
记录：待填的模板，咱们还没在开发板上验证过。
:::

## .data 怎么同时有两个地址

段可以有两个地址这件事，ld 手册讲基本概念的一节说得很直白，每个可装载或可分配的输出段有两个地址，VMA（虚拟地址，程序运行时段所在的地址）和 LMA（装载地址，段的内容被装进的地址），多数的情况下两个一样，不一样的一个典型例子是数据段装在 ROM 里、开机再复制进 RAM 的做法，手册原话给的正是嵌入式系统初始化全局变量的场景<RefLink id="4" preview="GNU ld manual, Basic Script Concepts：Every loadable or allocatable output section has two addresses" />。换到咱们这块板上，对应的关系就是 LMA 在 Flash，VMA 落在 SRAM 的地界。

脚本里的写法您上一页见过，`.data` 段的尾巴挂着两个去向：`>RAM AT >FLASH`。ld 手册讲段属性的一节解释了 `>区域` 和 `AT>区域` 两个关键字，`>区域` 定的是 VMA，`AT>区域` 定的是 LMA，`AT>` 让段被装进指定区域里的下一个空闲地址<RefLink id="5" preview="GNU ld manual, 3.6.8.2 Output Section LMA：The virtual address is specified by the Output Section Address, the load address by the AT or AT> keywords" />。所以 `.data` 的完整读法是这样的：变量运行时住在 SRAM（VMA），它们的初值存放在 Flash 里紧跟代码的空位上（LMA）。

咱们对黄金模板固件真跑一遍 `objdump -h`，报出来的头四行贴给您：

```bash
.dsh/rewrite/tools/firmware_probe.sh objdump -h
```

```output
Idx Name          Size      VMA       LMA       File off  Algn
  0 .isr_vector   0000010c  08000000  08000000  00001000  2**0
                  CONTENTS, ALLOC, LOAD, READONLY, DATA
  1 .text         00000ab8  0800010c  0800010c  0000110c  2**2
                  CONTENTS, ALLOC, LOAD, READONLY, CODE
  2 .data         0000000c  20000000  08000bc4  00002000  2**2
                  CONTENTS, ALLOC, LOAD, DATA
  3 .bss          00000004  2000000c  08000bd0  0000200c  2**2
                  ALLOC
```

四个段咱们整理成一张表，VMA 和 LMA 在表里各占一列地排开，您一眼能看出谁有两个地址：

| 段 | VMA（运行地址） | LMA（装载地址） | 尺寸 |
| --- | --- | --- | --- |
| .isr_vector | 0x08000000 | 0x08000000 | 0x10c（268 字节） |
| .text | 0x0800010c | 0x0800010c | 0xab8（2744 字节） |
| .data | 0x20000000 | 0x08000bc4 | 0xc（12 字节） |
| .bss | 0x2000000c | 无 LMA | 0x4（4 字节） |

`.isr_vector` 和 `.text` 的两列相同，它们在 Flash 里的位置住着，跑也跑在 Flash 里的同一处。`.data` 的两列分了家，VMA 0x20000000 落在 SRAM 的地界，LMA 0x08000bc4 紧跟在 `.text` 的末尾（0x0800010c 加 0xab8 正好是这个数），初值就躺在那里了。`.bss` 就更省了，它的 LMA 干脆没有，它是 NOBITS 类型的段，它的内容根本不存在于文件里，开机把它清零就完事了，这件事咱们在[变量初值从哪来那一页](../../05-boot-and-clock/01-from-reset-to-main/04-initial-values-of-variables)对着真固件走过了。

这里还有个值得您知道的差别，同样的固件拿 `readelf -S` 跑一遍，咱们看到的输出里只有一个 Addr 列：

```bash
.dsh/rewrite/tools/firmware_probe.sh readelf -S
```

```output
  [Nr] Name              Type            Addr     Off    Size   ES Flg Lk Inf Al
  [ 1] .isr_vector       PROGBITS        08000000 001000 00010c 00   A  0   0  1
  [ 2] .text             PROGBITS        0800010c 00110c 000ab8 00  AX  0   0  4
  [ 3] .data             PROGBITS        20000000 002000 00000c 00  WA  0   0  4
  [ 4] .bss              NOBITS          2000000c 00200c 000004 00  WA  0   0  4
```

`.data` 那行的 Addr 是 0x20000000，也就是咱们说的 VMA。readelf 的节头表不给 LMA，这个差别咱们得提醒您，查装载地址的时候要用 `objdump -h`，拿错了工具，您就只能看到一半的地址。

```mermaid
flowchart LR
    subgraph FLASH["Flash 0x08000000 起"]
        V[".isr_vector<br>0x08000000"]
        T[".text<br>0x0800010c"]
        D["初值那份 .data<br>LMA 0x08000bc4"]
        V --> T --> D
    end
    subgraph SRAM["SRAM 0x20000000 起"]
        R[".data<br>VMA 0x20000000"]
        B[".bss<br>0x2000000c（开机清零）"]
        R --> B
    end
    D -- "Reset_Handler 复制 12 字节" --> R
```

## 下划线符号：脚本和启动文件的接头

现在轮到咱们的第三个问题。启动文件里的 `.word _sidata`、`ldr r0, =_sdata`，符号本身在启动文件的文本里找不到定义，C 代码里也没有它们的定义，它们的正主就在链接脚本里。咱们把约定给您讲明白：链接脚本里写的 `符号 = 表达式`，会在链接期算出一个真地址，再登记进固件的符号表里，引用它的任何目标文件，链接器都会把算好的真地址填进去。ld 手册把这个机制放在给符号赋值的一节，`_sidata` 那行用的 `LOADADDR(.data)`，手册对它的定义是取指定段的绝对 LMA<RefLink id="6" preview="GNU ld manual, Builtin Functions：LOADADDR(SECTION) Return the absolute LMA of the named SECTION" />。

咱们把启动文件引用的六个下划线符号全对一遍真值，nm 咱们跑在黄金模板固件上：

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

每个数咱们都能跟前面的输出对上号。`_sdata` 和 `_edata` 的值是 0x20000000 和 0x2000000c，正是 `.data` 的 VMA 首尾。`_sbss` 和 `_ebss` 的值是 0x2000000c 和 0x20000010，正是 `.bss` 的首尾，您看 nm 末尾的 0x10 比开头大 4，正是 `.bss` 的尺寸。`_sidata` 的值是 0x08000bc4，跟 `objdump -h` 里 `.data` 的 LMA 一字不差，因为脚本里它就是拿 `LOADADDR(.data)` 算的。`_estack` 的值是 0x20005000，SRAM 的末尾。

启动文件拿这些符号干什么活，[逐行读启动文件那一页](../../05-boot-and-clock/01-from-reset-to-main/03-read-the-startup-file)已经带您走过全程了，这里咱们把接头的两边各自挑一句放在一起，您看它们咬合得多紧。脚本这一边的写法是：

```ld
_sidata = LOADADDR(.data);
.data : { _sdata = .; *(.data*) _edata = .; } >RAM AT >FLASH
```

咱们再看启动文件那一边的对应句子（`Reset_Handler` 里的搬运循环）：

```asm
  ldr r0, =_sdata      /* 目的地：SRAM 里 .data 的开头 */
  ldr r1, =_edata      /* 目的地结束 */
  ldr r2, =_sidata     /* 来源：Flash 里初值那份的开头 */
```

上面的三条 `ldr` 在链接期被填上符号表里的三个真值，运行期这个循环干的活，是把 0x08000bc4 起的 12 个字节，复制到 SRAM 的 0x20000000。脚本负责算地址，启动文件负责的是搬东西，下划线符号就是两边共同握着的那串坐标。`_estack` 的用法最特殊，它不参与任何搬运的活，它躺在向量表的开头那个字里，复位的那一刻由硬件读走装进 MSP，等 C 函数要压栈的时候，栈顶已经在 SRAM 的末尾等着咱们了。

这些符号的值在链接期就算定了，所以您改链接脚本（比如把 `.data` 挪个位置），启动文件的源码一行不用动，重新链接之后它拿到的坐标自动就是新的。这个解耦正是这套写法五十年来到处流传的原因，芯片厂商出的是启动文件，咱们用户出的是链接脚本，两边只靠固定的六个名字接头。

## 地址为什么写得这么死

[内存系统那一章的全景一页](../../03-memory/01-memory-map/02-f103-on-the-map)留过一句话，链接器凭什么把地址写得这么死。这一页咱们算是把答案走完了，链接器只认地址，它不知道芯片里装着什么，您在 MEMORY 里登记 0x08000000 是 64 KB 的 Flash，它就照这个地址摆段，烧录工具照这个地址写 Flash，启动代码照 `_sidata` 这个地址搬初值，一条链上谁都不翻数据手册的原文，全凭脚本里那几个数是准的。所以数错了不报错，段被摆上芯片没有的存储，写进去的东西谁也找不到。[存储物理那一章算 Flash 页数的一页](../../03-memory/03-memory-physics/01-flash-terrain)当时用过的装载地址 0x08000bc4，它的来历咱们这一页拿 `objdump -h` 给您补全了。

走到了这里，摆段的两个约定（向量表居首、`.data` 挂两个去向）和六个下划线符号的接头关系咱们都齐了，脚本、固件、启动文件三头的数咱们在本机全对上了。剩下一份材料咱们还没看，链接完成后自动生成的 map 文件里，还有一整张内存预算表等着咱们，[下一页咱们去读 map 文件](./03-reading-the-map)。

<ReferenceCard>
  <ReferenceItem
    id="1"
    author="STMicroelectronics"
    title="PM0056: STM32F10x Cortex-M3 programming manual"
    publisher="ST"
    year="2018"
    chapter="2.1"
    quotes="On reset, the processor loads the MSP with the value from address 0x00000000. || On reset, the processor loads the PC with the value of the reset vector, which is at address 0x00000004."
  />
  <ReferenceItem
    id="2"
    author="Arm Limited"
    title="Armv7-M Architecture Reference Manual, ARM DDI 0403E.e"
    publisher="Arm"
    year="2010"
    chapter="B1.5.3"
    quotes="Table B1-5 Vector table format: Word offset 0 is SP_main, the reset value of the Main stack pointer. || On reset, the processor initializes the vector table base address to an IMPLEMENTATION DEFINED address."
  />
  <ReferenceItem
    id="3"
    author="GNU Project"
    title="GNU ld manual（info ld）"
    publisher="Free Software Foundation"
    chapter="3.6.4.4 Input Section and Garbage Collection"
    quotes="When link-time garbage collection is in use (--gc-sections), it is often useful to mark sections that should not be eliminated. This is accomplished by surrounding an input section's wildcard entry with KEEP()."
  />
  <ReferenceItem
    id="4"
    author="GNU Project"
    title="GNU ld manual（info ld）"
    publisher="Free Software Foundation"
    chapter="Basic Script Concepts"
    quotes="Every loadable or allocatable output section has two addresses. The first is the VMA, the address the section will have when the output file is run. The second is the LMA, the address at which the section will be loaded. ... a data section is loaded into ROM, and then copied into RAM when the program starts up."
  />
  <ReferenceItem
    id="5"
    author="GNU Project"
    title="GNU ld manual（info ld）"
    publisher="Free Software Foundation"
    chapter="3.6.8.2 Output Section LMA"
    quotes="The load address is specified by the AT or AT> keywords. The AT> keyword takes the name of a memory region as an argument. The load address of the section is set to the next free address in the region."
  />
  <ReferenceItem
    id="6"
    author="GNU Project"
    title="GNU ld manual（info ld）"
    publisher="Free Software Foundation"
    chapter="Builtin Functions"
    quotes="LOADADDR(SECTION) Return the absolute LMA of the named SECTION."
  />
</ReferenceCard>
