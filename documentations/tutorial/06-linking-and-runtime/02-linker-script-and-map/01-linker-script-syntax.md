---
title: 链接脚本的语法：MEMORY、SECTIONS、点号、AT 与 KEEP
description: 咱们把模板的链接脚本复制一份改着玩，MEMORY 和 SECTIONS 各管什么，点号这个位置计数器怎么走，AT 怎么给一个段定两个地址，KEEP 怎么拦住垃圾回收，每一处都拿咱们真链接的结果说话。
chapter: 6
order: 1
tags:
  - toolchain
  - linker
difficulty: intermediate
---

# 链接脚本的语法：MEMORY、SECTIONS、点号、AT 与 KEEP

咱们在[启动文件那一页](../../05-boot-and-clock/01-from-reset-to-main/03-read-the-startup-file)见过启动代码里写着 `.word _sidata`、`.word _sdata`、`.word _sbss`，当时咱们留了一句话，说这些符号是链接脚本定义的。咱们在[黄金模板那一章通读链接脚本的那一页](../../00-foundations/05-golden-template/03-linker-script)已经把模板里的 `STM32F103C8TX_FLASH.ld` 整个认过一遍，知道了它讲了什么。本页咱们换个问法，回答的是语法层面的问题：MEMORY 和 SECTIONS 两块各管什么，脚本里满地都是的点号 `.` 是什么东西，`AT` 和 `KEEP` 两个关键字分别起什么作用。咱们把模板整个复制进了 `.dsh/rewrite/scratch/01-linker-script-syntax/`，讲到能动手验证的地方咱们就改一处、重新链接一遍，每份改动咱们都放进自己的子目录，拿真实的输出和报错来验证说法。

## 脚本的骨架：命令与符号赋值

链接脚本在咱们眼里就是个纯文本文件，语法跟 C 沾亲带故：注释咱们用 `/* */` 包起来，命令咱们一条条往下排。ld 手册在 Script Format 一节告诉咱们，咱们可以用分号把命令隔开，分号和空白都是可有可无的，脚本里怎么排链接器都认<RefLink id="1" preview="GNU ld 手册 Script Format 一节：脚本是一串命令，注释同 C" />。咱们数下来，模板里的东西拢共两样：命令和符号赋值。`ENTRY(Reset_Handler)` 与 MEMORY、SECTIONS 咱们算命令，`_estack = ...` 那一行咱们算符号赋值，逐个报给您看：

```ld
ENTRY(Reset_Handler)

_estack = ORIGIN(RAM) + LENGTH(RAM);   /* 栈顶 = SRAM 末尾 */

MEMORY
{
  RAM   (xrw) : ORIGIN = 0x20000000, LENGTH = 20K
  FLASH (rx)  : ORIGIN = 0x08000000, LENGTH = 64K
}

SECTIONS
{
  ... 中间是各个输出段的描述 ...
}
```

`ENTRY(Reset_Handler)` 声明程序的入口符号。手册在 Setting the Entry Point 一节给咱们列了确定入口的五条途径，脚本里的 `ENTRY` 排在第二位，仅次于命令行的 `-e` 选项<RefLink id="2" preview="GNU ld 手册 Setting the Entry Point 一节：入口的五种确定途径" />。咱们得知道芯片上电时并不读它，因为真正的入口裁决权在向量表手里，这一点咱们在[黄金模板那一章](../../00-foundations/05-golden-template/03-linker-script)核对过。MEMORY 前面的 `_estack = ORIGIN(RAM) + LENGTH(RAM)` 是符号赋值，它取的是内存区的参数，等咱们讲完 MEMORY 马上回头算它。真正的主体是 MEMORY 和 SECTIONS 两块，它们的分工咱们一句话就能说清：MEMORY 登记芯片上有哪些内存，SECTIONS 规定各个段怎么归并、往哪块内存里放。

```mermaid
flowchart LR
    A["main.o<br/>.text .data .bss"] --> C
    B["startup.o<br/>.text.Reset_Handler .isr_vector"] --> C
    C["SECTIONS<br/>把输入段归并成输出段"] --> D[">FLASH"]
    C --> E[">RAM"]
    D["FLASH 0x08000000 起 64K<br/>.isr_vector .text .data 的副本"]
    E["RAM 0x20000000 起 20K<br/>.data .bss"]
```

## MEMORY：登记芯片有哪些内存

手册在 MEMORY Command 一节开头告诉咱们，咱们不写 MEMORY 的时候，链接器默认会把所有可用的内存都拿去分配，而 MEMORY 命令让您把这件事接管过来：它描述芯片上内存块的位置和大小，之后链接器按内存区来安排段的地址，区装满了它会向咱们告警，但链接器绝不会为了塞得下就替咱们把段挪来挪去<RefLink id="3" preview="GNU ld 手册 MEMORY Command 一节：MEMORY 描述内存块的位置与大小" />。咱们对照模板，把每行的字段逐个读给您听：

```ld
MEMORY
{
  RAM   (xrw) : ORIGIN = 0x20000000, LENGTH = 20K
  FLASH (rx)  : ORIGIN = 0x08000000, LENGTH = 64K
}
```

`RAM` 和 `FLASH` 是咱们给内存起的名字。手册向咱们交代过命名空间的安排，所以区名跟符号名、文件名、段名都不冲突，因为它们在脚本里各占各的命名空间。括号里的 `xrw`、`rx` 是属性字母，咱们把它们读成可执行、可读、可写，咱们知道 Flash 没有写位，所以它只有 `rx`。`ORIGIN` 咱们读作起点的地址，`LENGTH` 咱们读作字节数，像 `20K`、`64K` 的写法是手册支持给咱们的带单位常量，一个 K 咱们记成 1024。两个起点地址跟芯片的对应关系，咱们在[内存系统那章摊开 4GB 地图](../../03-memory/01-memory-map/02-f103-on-the-map)的时候逐项对过。

登记完的内存区还配了函数给咱们调用。咱们用 `ORIGIN(区名)` 取回起点、用 `LENGTH(区名)` 取回容量，手册在 MEMORY Command 一节末尾给过咱们一个示例，咱们看它跟模板第一行如出一辙。现在咱们回看 `_estack = ORIGIN(RAM) + LENGTH(RAM)` 就透亮了：它等于 0x20000000 加上 0x5000，咱们算出来是 0x20005000。咱们知道 SRAM 里最后一个字节在 0x20004FFF，所以 0x20005000 是第一个越出 20KB SRAM 的地址，正好压在 SRAM 末尾的边界上。栈是从顶上往下长的，所以栈顶符号就定在这里，咱们在启动文件那一页的 nm 输出里见过它。

区容量要是写小了会怎么样？咱们复制了一份脚本，把 FLASH 的 `LENGTH = 64K` 改成 `LENGTH = 2K`，缩容的改动咱们放进 tiny-flash/ 目录，然后咱们重新链接，链接器当场就把咱们拒了：

```output
/usr/arm-none-eabi/bin/ld: STM32F1.elf section `.text' will not fit in region `FLASH'
/usr/arm-none-eabi/bin/ld: region `FLASH' overflowed by 976 bytes
collect2: error: ld returned 1 exit status
```

MEMORY 把容量当成了硬条件，内存区装不下的时候，它就给咱们报错拒链，上面那段报错就是它给的。可要是咱们反过来把 20K 写成 64K，脚本就把链接器骗过去了，变量会被摆到芯片没有的地址上。写大了的错误咱们在电脑上查不出来，只能烧到真正的开发板上才暴露得出来。

::: details 实验记录（待补）
验证层：真板（咱们手里的开发板，用调试器读写内存的命令就行）。
要观察什么：把 `LENGTH = 20K` 写大之后再链接出的固件烧进板子，咱们往 0x20004FFF 之后的地址写一个变量再读回来。
预期现象：咱们预期这一次访问会触发总线错误，或者读回的值跟写进去的对不上，因为芯片只有数据手册写明的 20 Kbytes SRAM，越界地址那里没有存储来应答咱们。
手册依据：咱们查 STM32F103x8/xB 数据手册开头的特性清单，里面写了 20 Kbytes of SRAM。
记录：待填的模板，咱们还没在开发板上验证过。
:::

## SECTIONS：规定段怎么归并、往哪放

手册在 SECTIONS Command 一节给的定义是，它告诉链接器怎么把输入段映射成输出段再放进内存<RefLink id="4" preview="GNU ld 手册 SECTIONS Command 一节：输入段到输出段的映射与摆放" />。咱们借 Basic Linker Script Concepts 一节的原文来用输入段和输出段两个词：每个目标文件带着自己的一串段，咱们把它们叫输入段，链接器合并进输出文件的段，咱们叫它输出段。手册把输出段描述的完整形状列在 Output Section Description 一节，咱们把常用部分摘出来：

```ld
段名 [地址] :
  {
    段体里的命令
  } [>内存区] [AT>内存区]
```

方括号是手册标注的可选部分，咱们得留下冒号和大括号。模板里最简单的两段，咱们摊开来看：

```ld
  .isr_vector :
  {
    KEEP(*(.isr_vector))
  } >FLASH

  .text :
  {
    *(.text*)
    *(.rodata*)
    _etext = .;
  } >FLASH
```

段体里的 `*(.text*)` 是输入段描述。星号替咱们匹配所有输入文件，`.text*` 匹配所有以 `.text` 开头的输入段名，所以整行咱们读作：把所有文件里所有 `.text` 开头的输入段，统统收进名为 `.text` 的输出段里。`*(.rodata*)` 咱们同理读，它收的是只读数据。咱们把挂尾上的 `>FLASH` 读成摆进 FLASH 区。摆放的规则手册在 MEMORY Command 一节交代过：段没写地址时，链接器把它放在区里下一个空闲地址。

SECTIONS 里的书写顺序，就是输出段在内存里的摆放顺序。咱们看到模板把 `.isr_vector` 排在头一个，所以向量表落在 FLASH 区的起点 0x08000000，正好是芯片上电取向量表的位置。咱们可别把这排顺序当装饰，向量表摆偏了芯片取到的入口就是错的，咱们下一页讲段的摆法时还要细算它。

## 点号：位置计数器

脚本里满地都是的 `.`，手册在 The Location Counter 一节给它起了名字，咱们管它叫位置计数器。原文说这个特殊的链接变量始终装着当前输出位置计数器的值，而且它只能在 SECTIONS 命令里出现<RefLink id="5" preview="GNU ld 手册 The Location Counter 一节：点号始终是当前输出位置计数器" />。咱们给它赋值，计数器就往前挪了。手册补了一条限制，说咱们在输出段内部不许把计数器往回挪。

咱们看看模板让点号干的活，它是给段的起止定符号：

```ld
  .text :
  {
    *(.text*)
    *(.rodata*)
    _etext = .;          /* 代码段到这里结束 */
  } >FLASH

  .data :
  {
    _sdata = .;          /* 数据段从这里开始 */
    *(.data*)
    _edata = .;
  } >RAM AT >FLASH
```

咱们看到链接器读到 `_etext = .` 时，点号里装的正是代码收完之后的地址，于是 `_etext` 这个符号就定在了那里。启动文件里的搬运和清零循环要的四个边界符号 `_sdata`、`_edata`、`_sbss`、`_ebss`，咱们认出来它们全是这么定出来的。

咱们知道点号自己会往前走，那能不能推它一把？咱们在复制的脚本里给 `.text` 的段体加了一行 `. = . + 0x100;`，咱们加这行的意思是把计数器往前垫 256 个字节，等于咱们在代码中间开了一个洞：

```ld
  .text :
  {
    *(.text*)
    . = . + 0x100;   /* 实验垫洞 */
    *(.rodata*)
    _etext = .;
  } >FLASH
```

垫洞的改动咱们放进 dot-pad/ 目录，链接出的固件就是 dot-pad/build/STM32F1.elf。咱们重新链接，objdump 和 nm 的输出咱们跟基线对照，基线是咱们改之前记下的：`.text` 0xab8 字节，`_etext` 落在咱们刚才说的 0x08000bc4 上。

```bash
arm-none-eabi-objdump -h dot-pad/build/STM32F1.elf | sed -n '5,8p'
```

```output
Idx Name          Size      VMA       LMA       File off  Algn
  0 .isr_vector   0000010c  08000000  08000000  00001000  2**0
                  CONTENTS, ALLOC, LOAD, READONLY, DATA
  1 .text         00000bb8  0800010c  0800010c  0000110c  2**2
```

```bash
arm-none-eabi-nm -n dot-pad/build/STM32F1.elf | grep -E " (_etext|_sidata)$"
```

```output
08000cc4 T _etext
08000cc4 A _sidata
```

咱们看到 `.text` 的尺寸从 0xab8 涨到了 0xbb8，多出来的正好是垫进去的 0x100。`_etext` 咱们对一下，它从 0x08000bc4 挪到了 0x08000cc4，位移咱们算出来同样是 0x100。size 工具报的 text 也从 3012 字节涨到了 3268 字节，跟 256 字节的洞对得上。咱们把这组数字放在一起，点号的动作就看得见了：它是一条随着内容推进而前进的游标，咱们赋值推它，段就跟着变长了，跟着它定值的符号也一起挪了。

## AT：同一个段，两个地址

`.data` 那一行的尾巴是全脚本最拐弯的一处，咱们看到它写着 `} >RAM AT >FLASH`。两个地址的概念咱们在[变量初值那一页](../../05-boot-and-clock/01-from-reset-to-main/04-initial-values-of-variables)已经铺过了，每个可分配的段有 VMA（virtual memory address，运行时的地址）和 LMA（load memory address，装载时的地址）两个地址<RefLink id="6" preview="GNU ld 手册 Basic Script Concepts 一节：VMA 与 LMA 的定义" />。`>RAM` 给的是 VMA，`AT >FLASH` 给的是 LMA。手册在 Output Section LMA 一节向咱们说明过两个关键字：`AT` 后面跟一个表达式，它指定确切的加载地址，而 `AT>` 后面跟内存区名，加载地址就落在区里下一个空闲地址上，再按对齐要求对齐好了，两个都不写时链接器才按它自己的规则猜<RefLink id="7" preview="GNU ld 手册 Output Section LMA 一节：AT 与 AT> 关键字" />。

AT 为什么非写不可？咱们把 `AT >FLASH` 从脚本里删掉，删 AT 的改动咱们放进 no-at/ 目录，然后咱们重新链接，链接出的固件就是 no-at/build/STM32F1.elf，咱们看 `.data` 变成了什么：

```bash
arm-none-eabi-objdump -h no-at/build/STM32F1.elf | sed -n '5,10p'
```

```output
Idx Name          Size      VMA       LMA       File off  Algn
  0 .isr_vector   0000010c  08000000  08000000  00001000  2**0
                  CONTENTS, ALLOC, LOAD, READONLY, DATA
  1 .text         00000ab8  0800010c  0800010c  0000110c  2**2
                  CONTENTS, ALLOC, LOAD, READONLY, CODE
  2 .data         0000000c  20000000  20000000  00002000  2**2
```

```bash
arm-none-eabi-nm -n no-at/build/STM32F1.elf | grep -E " (_sidata|_sdata|_etext)$"
```

```output
08000bc4 T _etext
20000000 D _sdata
20000000 A _sidata
```

咱们删掉 AT 之后，`.data` 的 LMA 列从基线的 0x08000bc4 变成了 0x20000000，跟 VMA 相等了。`_sidata` 也跟着变了，咱们读出来它从 0x08000bc4 变成 0x20000000。后果在启动那一刻兑现：`_sidata` 是搬运循环的源地址，现在它指到 SRAM 里去了，Flash 里的初值副本它够不着，所以 Reset_Handler 一开机就会拿 SRAM 里的随机内容，把咱们的变量全填上垃圾。`.data` 的初值副本从此在 Flash 里不存在了，咱们断电再上电一次，变量拿到什么全凭运气。一行 AT 保的就是这个。

::: details 实验记录（待补）
验证层：真板（咱们手里的开发板，用调试器读写变量的地址就行）。
要观察什么：烧入去掉 AT 的固件，咱们读一次变量，断电再上电复位之后咱们再读第二次。
预期现象：咱们预期第二次读回的值跟编译写定的初值对不上，因为咱们去掉 AT 之后，初值副本就不在 Flash 里了，SRAM 断一次电把内容丢了。
手册依据：咱们查变量初值那一页铺过的 VMA 与 LMA 之别，再加上咱们本页 objdump 输出里 LMA 等于 VMA 的那一行。
记录：待填的模板，咱们还没在开发板上验证过。
:::

## KEEP：别把向量表当垃圾收走

咱们在弄懂 KEEP 之前，得认识它的对手。CMakeLists 是咱们的构建配置文件，编译和链接的选项都写在里面，咱们打开它就能在编译选项里找到 `-ffunction-sections` 和 `-fdata-sections`，它们让编译器替咱们给每个函数和每个全局变量各开一个小段。咱们在链接选项里还能找到 `-Wl,--gc-sections`，它让链接器替咱们把没人引用的段整个回收掉，好帮咱们给固件瘦身。手册在 Input Section and Garbage Collection 一节向咱们说，垃圾回收启用时常常需要咱们标记某些段不许清除，办法就是把输入段的通配项用 `KEEP()` 包起来<RefLink id="8" preview="GNU ld 手册 Input Section and Garbage Collection 一节：KEEP 阻止 --gc-sections 清除段" />。

向量表恰好是垃圾回收最容易误清的东西：它不被任何代码引用，取向量表的是芯片硬件，咱们在程序里找不到任何一处调用它。咱们翻开 startup 汇编文件，它的大名是 startup_stm32f103xb.s。启动文件那一页咱们逐行读过的就是它。向量表住在名为 `.isr_vector` 的输入段里，里面是符号 `g_pfnVectors` 指着的一串 `.word`。链接器在代码里翻不到它的引用者，就把它当死代码处理了。咱们把脚本里 `KEEP(*(.isr_vector))` 改成不带 KEEP 的 `*(.isr_vector)`，去 KEEP 的改动咱们放进 no-keep/ 目录，然后咱们重新链接，向量表真的没了，链接出的固件就是 no-keep/build/STM32F1.elf：

```bash
arm-none-eabi-readelf -S no-keep/build/STM32F1.elf | grep -E "isr_vector|\.text|\.data"
```

```output
  [ 1] .text             PROGBITS        08000000 001000 000a98 00  AX  0   0  4
  [ 2] .data             PROGBITS        20000000 002000 00000c 00  WA  0   0  4
```

咱们在 readelf 列出来的段表里已经找不到 `.isr_vector` 了，`.text` 顶了上来，咱们看到它从 0x0800010c 挪到了 0x08000000。size 报的固件也瘦了 300 字节，而数字正是从 3012 降到了 2712，瘦掉的部分就是整张向量表加上对齐。固件链接成功了，看起来倒是一切正常，可等咱们把它烧进芯片，上电取向量表会在 0x08000000 读到 Reset_Handler 的机器码，向量表整个没了。这样的固件咱们在电脑上怎么检查都发现不了问题，只有烧到真正的开发板上才会当场跑飞：

::: details 实验记录（待补）
验证层：真板（咱们手里的开发板，用调试器读寄存器的读数就行）。
要观察什么：烧入去掉 KEEP 的固件之后，咱们复位芯片，读 PC（程序计数器）和 SP（栈指针）的初值。
预期现象：正常固件复位后 PC 应当指向 Reset_Handler 的地址，咱们预期 SP 是 0x20005000。这版固件取向量取错了表，咱们读回的 PC 与 SP 都该是错位的值，咱们的理由是 Armv7-M 架构的规定，复位后咱们从向量表第 0 项读 SP、再从第 1 项读 PC。
手册依据：咱们查 Armv7-M 架构参考手册 B1.5.3 节。
记录：待填的模板，咱们还没在开发板上验证过。
:::

咱们再看模板脚本里其余几处 KEEP，它们守的是同类的东西：`.preinit_array`、`.init_array`、`.fini_array` 三段初始化数组，咱们知道也没人引用它们，因为引用是启动代码在运行时按符号边界走的，所以它们也得咱们用 KEEP 包起来，不然垃圾回收会把咱们全局对象的构造函数收走。C++ 全局对象的构造函数指针就住在这些数组里，链接器要是收走了它们，全局对象就不构造了。

## 从语法到摆法

本页咱们改了四处脚本，每处都拿链接结果验证了作用：FLASH 缩到 2K 让 MEMORY 的溢出报错露了面，点号垫洞 0x100 让 `.text` 变长、`_etext` 挪了位，删 `AT >FLASH` 丢了 `.data` 的 Flash 副本，去 KEEP 丢了向量表。SECTIONS 的顺序咱们没改它，那是靠读脚本看出来的摆放规则：SECTIONS 里写的顺序就是内存里摆的顺序，所以模板把向量表排在 FLASH 的起点。语法读通了，[下一页](./02-placing-sections)咱们把注意力换成摆法本身，看每一段到底为什么摆在现在的位置，启动文件又是怎么跟这套摆法对接的，读完以后咱们再到第三页，由咱们拿 map 文件做一次内存预算。

<ReferenceCard>
  <ReferenceItem
    id="1"
    title="GNU ld 手册（GNU Binutils 2.47，随工具链的 info 文档）"
    author="Free Software Foundation"
    chapter="Script Format 节"
  />
  <ReferenceItem
    id="2"
    title="GNU ld 手册（GNU Binutils 2.47，随工具链的 info 文档）"
    author="Free Software Foundation"
    chapter="Setting the Entry Point 节"
  />
  <ReferenceItem
    id="3"
    title="GNU ld 手册（GNU Binutils 2.47，随工具链的 info 文档）"
    author="Free Software Foundation"
    chapter="MEMORY Command 节"
  />
  <ReferenceItem
    id="4"
    title="GNU ld 手册（GNU Binutils 2.47，随工具链的 info 文档）"
    author="Free Software Foundation"
    chapter="SECTIONS Command 节"
  />
  <ReferenceItem
    id="5"
    title="GNU ld 手册（GNU Binutils 2.47，随工具链的 info 文档）"
    author="Free Software Foundation"
    chapter="The Location Counter 节"
  />
  <ReferenceItem
    id="6"
    title="GNU ld 手册（GNU Binutils 2.47，随工具链的 info 文档）"
    author="Free Software Foundation"
    chapter="Basic Linker Script Concepts 节"
  />
  <ReferenceItem
    id="7"
    title="GNU ld 手册（GNU Binutils 2.47，随工具链的 info 文档）"
    author="Free Software Foundation"
    chapter="Output Section LMA 节"
  />
  <ReferenceItem
    id="8"
    title="GNU ld 手册（GNU Binutils 2.47，随工具链的 info 文档）"
    author="Free Software Foundation"
    chapter="Input Section and Garbage Collection 节"
  />
</ReferenceCard>
