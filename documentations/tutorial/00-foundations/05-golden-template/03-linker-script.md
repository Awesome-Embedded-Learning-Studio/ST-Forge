---
title: 链接脚本：芯片的两块内存，一张地图分完
description: 把 firmware/STM32F103C8TX_FLASH.ld 从头读一遍：MEMORY 里登记的 Flash 与 SRAM 两块地、ENTRY 声明的入口、向量表为什么必须住在 Flash 最前面，以及 .data 一份内容两个地址的双地址设计。
chapter: 0
order: 3
tags:
  - blue-pill
  - toolchain
difficulty: beginner
---

# 链接脚本：芯片的两块内存，一张地图分完

[上一页读 CMakeLists](./02-cmakelists)的时候，咱们在链接选项里留了一句没展开：`-T` 把布局的摆放交给链接脚本。这一页咱们就把这个留白补上，咱们把链接脚本从头到尾读一遍，读完之后您要能回答一个问题：编译器交出来的那些代码和数据，各自被摆到了芯片的哪块地、哪个地址上。

链接脚本是什么？它是给链接器看的布局说明书，它的英文名字是 linker script。咱们写好它，链接器就按里面登记的地块和摆放规则，把一个个目标文件里的段拼装成最终的固件。整个脚本咱们数过，一共七十来行的篇幅，管的事其实就两层：MEMORY 登记芯片有哪些内存，SECTIONS 再替咱们规定各种段往哪块内存里放。

## 核对家底：MEMORY 登记的地块

咱们把脚本里靠前的一段实质内容摊开看：

```ld
MEMORY
{
  RAM   (xrw) : ORIGIN = 0x20000000, LENGTH = 20K
  FLASH (rx)  : ORIGIN = 0x08000000, LENGTH = 64K
}
```

MEMORY 里登记的是芯片家里有的内存。每一行的四个字段，咱们逐个认。头一项是给地块起的名字（RAM、FLASH），咱们后面引用用的就是它。括号里的属性字母说明这块地能干什么，`xrw` 咱们可以读成可执行、可读、可写的意思，`rx` 就是可执行、可读的意思，Flash 当然不能像 SRAM 那样随写随改，所以属性里少了个 `w`。`ORIGIN` 咱们当起点地址读，`LENGTH` 就是容量的意思。合起来咱们这么读：Flash 这块地从 0x08000000 起家，住的容量是 64 KB，SRAM 从 0x20000000 起了家，容量咱们记成 20 KB。

这些数咱们不能光信脚本，得回到芯片的身份证上核对。咱们拿 F103C8 的数据手册查过，它的特性列表印着 “64 or 128 Kbytes of Flash memory”，SRAM 那一行咱们读到的数字是 “20 Kbytes of SRAM”，咱们这块 C8 落在哪一档，得看部件号的解码表，解码那一行咱们找到的是 “8 = 64 Kbytes of Flash memory”，也就是型号尾巴上的 8 对应的正是 64 KB<RefLink id="1" preview="STM32F103x8/xB datasheet：特性列表 64 or 128 Kbytes of Flash memory、20 Kbytes of SRAM；部件号解码 8 = 64 Kbytes of Flash memory" />，跟脚本登记的严丝合缝。起家地址 0x08000000 和 0x20000000 两个门牌，咱们在[内存系统那一章摊开 4GB 地图的时候](../../03-memory/01-memory-map/02-f103-on-the-map)逐项对过，F103 的代码区就从 0x08000000 落位。脚本和数据手册两头对数都对上了，整张地图咱们用着才踏实。

要是其中一个数写错了会怎么样？比如把 SRAM 的 20K 写成 64K，链接器就会以为 SRAM 比实际的大，把变量摆到芯片根本没有的地址上。程序真烧进去跑起来了，它读写到那片不存在的地，芯片就直接跑飞了，连个报错都不给咱们留。所以笔者建议您复制新工程换了型号的时候，MEMORY 这一段永远放在核对名单的头部，别的不说，它错了连报错都未必有。

## ENTRY(Reset_Handler)：说给链接器和调试器听的入口

MEMORY 往前还有一行咱们还没念：`ENTRY(Reset_Handler)`。它声明整个程序的入口符号是 Reset_Handler。链接器会把这个符号的地址，写进最终 ELF 文件的入口字段。ELF 是什么呢，它是链接器输出的带符号表、后缀叫 .elf 的文件，也就是链接的最终产物。咱们后面[第一次用 GDB](./08-first-gdb)问 Reset_Handler 在哪儿，问到的就是这个地址。

不过这里有个容易记岔的事实，咱们得说清楚：硬件上电的时候并不读 ELF 的入口字段，芯片是从 Flash 最前面的向量表按表取入口的。这是 Armv7-M 架构定下的硬性安排，架构手册 B1.5.3 讲向量表的地方写明，表里第 0 项存的是栈指针的初始化值，后面跟着各个异常处理函数的入口地址<RefLink id="2" preview="Armv7-M Architecture Reference Manual, B1.5.3 The vector table" />。所以 ENTRY 更多是说给链接器和调试器听的，真正的入口裁决权在向量表手里。Reset_Handler 这个函数本身长什么样、它开机都干了什么，咱们在[处理器章裸读启动文件那一页](../../02-processor/03-assembly/06-read-the-startup-file)已经逐行读过了。

MEMORY 前面还有一行容易看漏的赋值，咱们顺手把它也认了：

```ld
_estack = ORIGIN(RAM) + LENGTH(RAM);   /* 栈顶 = SRAM 末尾 */
```

咱们把这一行读下来，它算出来的符号叫 `_estack`，值是 SRAM 的起点加容量。数咱们代一遍，0x20000000 加上 20 KB 的容量，得出来的就是 0x20005000，正好落在 SRAM 的末尾。栈往哪边长？它是从高处往低处走的，所以把栈顶定在 SRAM 的最后一格，栈往下长就不容易闯进别的数据的住处。开机的时候，启动代码做的第一件事就是把这个值装进栈指针 SP，这一下咱们在[裸读启动文件那一页](../../02-processor/03-assembly/06-read-the-startup-file)逐行读过。

## SECTIONS：一张摆放图顺着读下来

咱们接着进入 `SECTIONS`，它是全篇的主体。咱们把整个文件的剩余部分原样摊在这里，您开着它，咱们顺着读：

```ld
SECTIONS
{
  /* ── 中断向量表，必须放最前面 ── */
  .isr_vector :
  {
    KEEP(*(.isr_vector))
  } >FLASH

  /* ── 代码 + 只读数据 ── */
  .text :
  {
    *(.text*)
    *(.rodata*)
    _etext = .;
  } >FLASH

  /* ── 初始化数组（C++ 全局对象构造，C 也保留以防万一）── */
  .preinit_array :
  {
    PROVIDE_HIDDEN(__preinit_array_start = .);
    KEEP(*(.preinit_array*))
    PROVIDE_HIDDEN(__preinit_array_end = .);
  } >FLASH

  .init_array :
  {
    PROVIDE_HIDDEN(__init_array_start = .);
    KEEP(*(SORT(.init_array.*)))
    KEEP(*(.init_array*))
    PROVIDE_HIDDEN(__init_array_end = .);
  } >FLASH

  .fini_array :
  {
    PROVIDE_HIDDEN(__fini_array_start = .);
    KEEP(*(.fini_array*))
    PROVIDE_HIDDEN(__fini_array_end = .);
  } >FLASH

  /* ── 初始化数据：Flash 存储，运行时复制到 SRAM ── */
  _sidata = LOADADDR(.data);
  .data :
  {
    _sdata = .;
    *(.data*)
    _edata = .;
  } >RAM AT >FLASH

  /* ── 未初始化数据：SRAM，启动文件负责清零 ── */
  .bss :
  {
    _sbss = .;
    *(.bss*)
    *(COMMON)
    _ebss = .;
  } >RAM
}
```

### 向量表住最前排

头一个出场的，咱们看 `.isr_vector` 段：

```ld
.isr_vector :
{
  KEEP(*(.isr_vector))
} >FLASH
```

段名后面挂的 `>FLASH`，咱们把它读成“这个段摆进 MEMORY 里叫 FLASH 的那块地”。它是 SECTIONS 里头一个摆的段，所以落在 Flash 的起点 0x08000000 上，正好是芯片上电取向量表的位置。向量表是必须住在 0x08000000 的，芯片开机取向量表只认这个地址，摆偏了芯片取到的入口就是错的，咱们整支程序都起不来。

段体里那个 `KEEP` 值得咱们多看一眼。CMakeLists 里有个咱们上一页见过的链接选项 `--gc-sections`，它让链接器把没人引用的段整个扔掉，为的是给固件瘦身。不过向量表就是没人“调用”它的那类段，硬件是按地址取表的，链接器在代码里找不到它的调用者，一不留神就会把它当垃圾给扔了。`KEEP` 就是在这里站岗的，咱们可以把它读成一句叮嘱，告诉链接器：这段不管有没有人的引用都得留着。至于 `--gc-sections` 怎么把五十八个源文件瘦身成三 KB，咱们在[编译链路那一页](./06-build-chain)拿真数字看过效果。

### .text 与三个 init_array

再往下 `.text` 段装的是代码和只读数据，`*(.text*)`、`*(.rodata*)` 两个通配把所有目标文件里同名开头的段全收进来，摆完了就记下结束地址 `_etext`。紧跟着的三个 init_array 段呢，是 C++ 风格的初始化数组，C++ 用它们在 main 之前跑全局对象的构造函数。咱们这是 C 工程，眼下其实用不上它们，不过模板还是留了一份以防万一，哪天真有 C++ 文件混进来的话，咱们也不至于手忙脚乱。

### .data：一份内容，两个地址

再往下就走到咱们要停脚细看的地方了：

```ld
.data :
{
  _sdata = .;
  *(.data*)
  _edata = .;
} >RAM AT >FLASH
```

`.data` 段装的是有初值的全局变量，比如咱们写 `int count = 5;` 这样带初值的量。它末尾挂了两个去向，这是全篇最妙的一处：`>RAM` 说的是它们运行时住在 SRAM，`AT >FLASH` 说的是它们的初值还得在 Flash 里存一份。一份内容、两个地址，运行地址在 SRAM，装载地址在 Flash。

为什么要这么绕？这是 Flash 和 SRAM 的脾气逼出来的，咱们把两边的难处摆一摆就明白。Flash 断了电能保住内容，可它写起来的速度慢、还得按页擦，变量天天改的活儿咱们没法交给它。SRAM 咱们改起来快，可它一断电就全忘了。所以初值只能寄存在 Flash 里熬过上电前的黑暗，等开了机再搬进 SRAM 里去干活。执行搬运的就是启动代码，它拿 `_sidata` 这个符号找到 Flash 侧初值的起点（`_sidata = LOADADDR(.data)` 里的 `LOADADDR` 取的正是装载地址），把 `.data` 的内容原样复制到 `_sdata` 到 `_edata` 之间。这次搬运咱们在[第一次 GDB 那一页](./08-first-gdb)已经在反汇编里亲眼看着它发生了，查符号和下断点这几条命令在离线的调试器里真跑过，真要在芯片上单步的话，得等咱们把 ST-Link 接到板子上。

段体两侧那些符号就是搬运的坐标：`_sdata`、`_edata` 划 SRAM 侧的起止，`_sidata` 划 Flash 侧初值的起点，后面的 `_sbss`、`_ebss` 划的是清零的地界。链接完成之后它们都会变成真地址，启动代码就是拿这几个坐标干活的，所以咱们裸读启动文件的时候见过的两条复制循环，对照的正是这里。

::: details 实验记录（待补）
验证层：真板（咱们手里的开发板，用调试器读内存的读数就行）。
要观察什么：上电搬完之后，咱们读 `_sdata` 到 `_edata` 这段 SRAM，再读 Flash 里 `_sidata` 开始的那段。
预期现象：咱们读回来的两段内容应当逐字节相同，理由是启动代码把 Flash 侧的初值复制进了 SRAM 侧。
手册依据：本页链接脚本自己的语义，`.data` 段挂的是 `>RAM AT >FLASH` 两个去向，`_sidata = LOADADDR(.data)` 取的正是装载地址，再对上启动代码里 `_sdata` 到 `_edata` 的复制循环。
记录：待填的模板，咱们还没在开发板上验证过这一步。
:::

紧跟着的 `.bss` 段就省事多了，它装的是没给初值（或者给了零初值）的全局变量。咱们看它的去向，它只写了 `>RAM`，没带上 `AT >FLASH` 的尾巴，所以只占 SRAM 的地盘，也不占 Flash 的地方。道理咱们不难想，零值是不用存的，启动代码开机把 `_sbss` 到 `_ebss` 这段全部写成零就行了，存一片零进 Flash 的事，咱们怎么看都觉得浪费。代码里 `*(.bss*)` 底下多写的那行 `*(COMMON)`，咱们也认一下：它收的是叫 COMMON 的公共段，有的编译器会把没给初值的全局变量放进那里头，链接的时候，咱们看链接器怎么靠这一行把它们并进 .bss，最后跟别的零初值变量一起落在同一块被清零的地界。

## 合上脚本之前

剩下的段咱们就不再逐个停脚了。段与段更完整的语义、堆和栈怎么在整张地图上过日子，链接与运行时那一章会整章地讲，这一页认清地形就够用了。下一页咱们回到 `firmware/` 目录，咱们一起去翻[公共底座与 main.c](./04-firmware-and-main)那一页。

<ReferenceCard>
  <ReferenceItem
    id="1"
    author="STMicroelectronics"
    title="STM32F103x8/xB datasheet"
    publisher="ST"
    chapter="特性列表与部件号解码"
    quotes="64 or 128 Kbytes of Flash memory || 8 = 64 Kbytes of Flash memory || 20 Kbytes of SRAM"
  />
  <ReferenceItem
    id="2"
    author="Arm Limited"
    title="Armv7-M Architecture Reference Manual, ARM DDI 0403E.e"
    publisher="Arm"
    chapter="B1.5.3 The vector table"
    quotes="The vector table contains the initialization value for the stack pointer, and the entry point addresses of each exception handler."
  />
</ReferenceCard>
