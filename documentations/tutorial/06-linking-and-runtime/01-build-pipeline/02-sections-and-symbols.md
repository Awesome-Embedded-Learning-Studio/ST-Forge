---
title: 目标文件里的节与符号
description: 咱们用 readelf 和 nm 打开 main.o，看函数和变量各落进哪一节、符号表每列记什么，再数固件里 57 个 WEAK 符号。
chapter: 6
order: 2
tags:
  - toolchain
  - build
difficulty: intermediate
---

# 目标文件里的节与符号

[上一页咱们走了从 C 到 ELF 的四步](./01-four-steps)，四步走完咱们又把黄金模板编了一遍，这回打开的是模板里 main.c 编出来的 main.o，后文命令里的 `obj/main.o` 就是那次构建留在 obj 目录下的产物。这个文件咱们一直没打开看过，里面装了什么、按什么顺序装的，对咱们来说都还是黑盒。所以咱们现在打开它：节是编译器打包用的格子，符号表是给每个名字登记的册子。咱们拿 `readelf -S` 看它的节头表，再用 `readelf -s` 和 nm 看它的符号表，最后咱们对整个固件跑一次 `nm --numeric-sort`，把四个关键名字的落点咱们在内存里一个个认出来。

## 节头表：readelf -S 看到 23 个节

readelf 的手册对 `-S` 的说明只有一句话，说的是显示文件的节头表里装的信息。节头表是文件自带的一张目录，登记着每一节叫什么名、什么类型、多大、有什么标志。咱们对 main.o 跑一下：

```bash
arm-none-eabi-readelf -S obj/main.o
```

咱们挑要紧的贴出来，第 6 到 18 号的 13 个条目省掉了，里头是调试节、它们的重定位表和一个 `.comment`（编译器版本说明），完整的您自己跑一遍就有：

```output
There are 23 section headers, starting at offset 0xfec:

Section Headers:
  [Nr] Name              Type            Addr     Off    Size   ES Flg Lk Inf Al
  [ 0]                   NULL            00000000 000000 000000 00      0   0  0
  [ 1] .text             PROGBITS        00000000 000034 000000 00  AX  0   0  2
  [ 2] .data             PROGBITS        00000000 000034 000000 00  WA  0   0  1
  [ 3] .bss              NOBITS          00000000 000034 000000 00  WA  0   0  1
  [ 4] .text.startu[...] PROGBITS        00000000 000034 000068 00  AX  0   0  4
  [ 5] .rel.text.st[...] REL             00000000 000cdc 000030 08   I 20   4  4
  [19] .ARM.attributes   ARM_ATTRIBUTES  00000000 000ac0 00002d 00      0   0  1
  [20] .symtab           SYMTAB          00000000 000af0 000180 10     21  17  4
  [21] .strtab           STRTAB          00000000 000c70 00006c 00      0   0  1
  [22] .shstrtab         STRTAB          00000000 000f1c 0000cd 00      0   0  1
```

贴出来的每一行都是咱们照着终端抄的，一个字都没有动过的。咱们从表里挑几行，挑的都是读文件时真正用得上的。

`[ 1] .text`、`[ 2] .data`、`[ 3] .bss` 头三行您得留意 Size 列，列里的三个尺寸全都是 000000。main.c 里咱们一个全局变量都没有写，所以传统的三个大格子是空的，编译器还是按惯例把格子盖出来了，盖完了才发现里面没东西可装。真正装了代码的是 `[ 4] .text.startup.main`，占了 68 个字节，十六进制的 0x68 咱们换算成十进制正好是 104，这就是 main 一个函数的全部机器码。名字里带 startup 是优化的安排，gcc 在 `-O2` 下把 main 归进了启动函数专用的一节。

为什么函数会有自己专属的节名？这是编译选项干的事。gcc 手册对 `-ffunction-sections` 和 `-fdata-sections` 的说明是：在目标支持任意分节的前提下，把每个函数或每个数据项放进输出文件里自己的一节，函数名或数据项名就是节名的出处。咱们模板的 CMakeLists 给所有源文件都加上了 `-ffunction-sections` 和 `-fdata-sections` 两个选项，所以 main 落进了 `.text.startup.main`。这样做是给链接器留的余量，[链接脚本那一页](../../00-foundations/05-golden-template/03-linker-script)里咱们见过脚本用 `*(.text*)` 把它们全收走，没人引用的函数节就能被 `--gc-sections` 整节丢掉。

表里剩下的节，咱们给您归归类。带 `.rel.` 前缀的是重定位表，main.o 里的地址都还是零（看 Addr 列），您还不知道链接器最后会把 `main` 挪到哪儿去，所以待修正的位置咱们就记在重定位表里了，等链接的时候补上。带 `.debug_` 前缀的一串是调试信息，CMake 的 RelWithDebInfo（带优化也带调试信息的构建档位）给咱们带了 `-g`，函数在源码第几行、变量叫什么，都给登记在这些节里了，调试器读的就是它们。`.ARM.attributes` 记的是代码要求的架构特性，链接器靠它检查的是各目标文件能不能拼在一起。最后三个 SYMTAB 和 STRTAB 就是那本登记册子的本体和它旁边的两块字符串仓库：`.symtab` 是符号表本体，`.strtab` 和 `.shstrtab` 是两块存字符串的仓库，存的分别是符号名和节名，表里存的只是偏移。

## 变量落到哪一节：拿一个带变量的文件试

main.c 里咱们没写变量，变量落在哪就看不着了。咱们写了 vars.c，四种常见写法各放了一个进去：

```c
#include <stdint.h>

uint32_t initialized = 0x12345678;   /* 有初值的全局变量 */
uint32_t zeroed[4];                  /* 没给初值的数组 */
const uint32_t table[3] = {1, 2, 3}; /* const 常量 */
static uint32_t counter;             /* 文件内 static 变量 */

uint32_t sum(void) {
  counter++;
  return table[0] + table[1] + table[2] + initialized;
}
```

咱们用跟模板相同的编译选项编出了 vars.o，编完咱们跑 nm。nm 的手册开头写着，它列出目标文件里的符号，每个符号显示三样：符号值（默认十六进制）、符号类型的字母、符号名。字母的含义手册给了表，咱们用到的几条在下面的表里引了原文。咱们的输出在这里：

```bash
arm-none-eabi-nm obj/vars.o
```

```output
00000000 b counter
00000000 D initialized
00000000 T sum
00000000 R table
00000000 B zeroed
```

五个名字配了五条字母，咱们一条条认过去：

| 字母 | 手册的意思 | 咱们手里的例子 |
| --- | --- | --- |
| `T`/`t` | in the text (code) section，代码进的是 text | 函数 sum 拿到的就是它 |
| `R`/`r` | in a read only data section，装的是只读数据 | const 数组 table |
| `D`/`d` | in the initialized data section，装的是有初值的数据 | initialized |
| `B`/`b` | in the BSS data section，装零初始化或未初始化的数据 | 数组 zeroed 和 static 的 counter |
| `U` | undefined，在本文件里只有引用，定义是别人的 | main.o 里的 HAL_Init 那一批 |

大写的字母表示全局符号，小写的表示本文件可见。counter 是 static 的，所以它拿的是小写 `b`，其余四个都是全局的，清一色的大写。别的字母（`W` 咱们讲弱符号的时候用到）您查 gnu binutils 手册 nm 一节的符号类型表，里面列了全部条目的。

节名这边咱们也看了，gcc 手册说了，函数名或数据项名就是节名的出处，所以 vars.o 里开的是 `.bss.counter`、`.rodata.table`、`.bss.zeroed`、`.data.initialized` 这样的专节，咱们跑一遍 readelf -S 就能一个个看到。

text、rodata、data、bss 四类格子的分工就此齐全了。函数的机器码进的是 text。const 数据进的是 rodata，标志列里只有 A（alloc）而没有 W（write），运行时您想改它，硬件都会拦下来的。有初值的进 data。没初值和初值为零的进 bss，您留意它们的类型是 NOBITS，bss 在文件里是不占字节的，只登记了个长度，搬运时按长度清零就行了。变量初值上电后怎么从 Flash 搬进 RAM，咱们在[变量初值那一页](../../05-boot-and-clock/01-from-reset-to-main/04-initial-values-of-variables)已经逐字节跟过了，这边就不重复那套流程了。

## 符号表里记了什么：readelf -s 的每一列

节和变量都有了，符号表是把它们登记起来的花名册。readelf 手册对 `-s` 的说明是：显示文件符号表节里的条目。咱们对 main.o 跑：

```bash
arm-none-eabi-readelf -s obj/main.o
```

```output
Symbol table '.symtab' contains 24 entries:
   Num:    Value  Size Type    Bind   Vis      Ndx Name
     0: 00000000     0 NOTYPE  LOCAL  DEFAULT  UND 
     1: 00000000     0 FILE    LOCAL  DEFAULT  ABS main.c
     2: 00000000     0 SECTION LOCAL  DEFAULT    1 .text
     3: 00000000     0 SECTION LOCAL  DEFAULT    2 .data
     4: 00000000     0 SECTION LOCAL  DEFAULT    3 .bss
     5: 00000000     0 SECTION LOCAL  DEFAULT    4 .text.startup.main
     6: 00000000     0 NOTYPE  LOCAL  DEFAULT    4 $t
     7: 00000060     0 NOTYPE  LOCAL  DEFAULT    4 $d
    17: 00000001   104 FUNC    GLOBAL DEFAULT    4 main
    18: 00000000     0 NOTYPE  GLOBAL DEFAULT  UND HAL_Init
    19: 00000000     0 NOTYPE  GLOBAL DEFAULT  UND SystemClock_Config
    20: 00000000     0 NOTYPE  GLOBAL DEFAULT  UND HAL_GPIO_Init
    21: 00000000     0 NOTYPE  GLOBAL DEFAULT  UND HAL_GPIO_WritePin
    22: 00000000     0 NOTYPE  GLOBAL DEFAULT  UND HAL_Delay
    23: 00000000     0 NOTYPE  GLOBAL DEFAULT  UND HAL_GPIO_TogglePin
```

（第 8 到 16 条是各个 debug 节的 SECTION 条目，第 6、7 条的 `$t` 和 `$d` 是编译器放进代码节里的分界标记，`$t` 标一段 Thumb 代码的起点，`$d` 标一段数据的起点，都跟咱们的函数名无关，这几条咱们一起省了）

每一列记什么，咱们逐列过。Value 记的是符号值，在 main.o 里清一色是零或近零的值，其实链接这会儿还没发生，您看到的零是占位的。Size 记的是字节数，main 的 104 咱们已经见过两次了。Type 区分的是符号的类型，FUNC 指的是函数，OBJECT 指的是数据对象，FILE 指的是源文件名，SECTION 指的是节的起点。Bind 记的是绑定强度，GLOBAL 指的是普通全局符号，WEAK 指的是弱符号，咱们讲强符号弱符号的时候专门讲它。Ndx 记的是符号归属哪个节，main 的 Ndx 是 4，对照上一节的表，对的就是 `.text.startup.main`。写 UND（undefined）的表示本文件只用到这个名字，定义还在别人的文件里。写 ABS 的是绝对的值，链接动不了它，源文件名那一行就是这样的。

UND 的那 6 条值得多看一眼。main 调了 HAL_Init 这些函数，可 main.o 编译时根本没见过它们的实现，编译器能做的只有记下名字，外加一句留给链接器的“地址等别人给我”。链接器把所有目标文件的 UND 和定义配对，咱们自己也能照着配一把，拿输出里的六个 UND 名字挨个去找同名的 GLOBAL 定义，哪个名字咱们找不到定义，链接的时候才报 undefined reference。

咱们再对同一个文件跑 `nm --numeric-sort`，看同一份符号表的另一种排版：

```output
         U HAL_Delay
         U HAL_GPIO_Init
         U HAL_GPIO_TogglePin
         U HAL_GPIO_WritePin
         U HAL_Init
         U SystemClock_Config
00000000 T main
```

nm 按地址数值排，六个 UND 符号的值都是零，就按名字排在了前头，main 的零地址跟它们打了个平手，排在了末尾。nm 省着只印值的，UND 符号的值它干脆不印，两个工具读的是同一张 `.symtab`，哪个顺手咱们用哪个。

## 强符号与弱符号：HAL 为什么大量标 weak

Bind 列里剩下的第三种值，咱们单独拎一节来讲。咱们来做个小实验，在 weak_demo.c 里放一个 weak 函数和一个普通的全局函数：

```c
#include <stdint.h>

__attribute__((weak)) uint32_t on_timeout(void) { return 1; }
uint32_t strong_pair(void) { return 2; }
```

```bash
arm-none-eabi-nm obj/weak_demo.o
```

```output
00000000 W on_timeout
00000000 T strong_pair
```

weak 函数拿到的字母是大写 `W`。binutils 手册给这个字母写的规则原文是：当一个弱定义符号和一个普通定义符号一起链接时，用普通定义的那个，错误是不会报的。这就是弱符号的全部机关，它是个可以让位的定义。两个普通全局符号要是重了名，链接器直接把 multiple definition 错报给您。一个弱的一个强的，强的赢。只有弱的没有强的，就用弱定义的那个顶上。咱们把刚才的规则对着 weak_demo.o 的输出再走一遍。咱们看到 on_timeout 只有弱定义，没有强的来抢，它就自己顶上了。strong_pair 是普通的全局定义，咱们谁也别想顶掉它。

HAL 把这个机制用在了自己不知道答案的地方。咱们数过固件的符号表，WEAK 绑定的条目有 57 个，它们分成了两类。

第一类是启动文件里的，那里的每个异常和中断入口都写好了 weak 声明，再用汇编的 `.thumb_set`，把名字都指到同一个 Default_Handler 的入口上，咱们 grep 能数出一长排。您在 C 里写了自己的 `void SysTick_Handler(void)`，链接时强定义把弱定义压下去了，向量表里登记的就是您的函数。您没写，这个中断来了就落进 Default_Handler 死循环。两种情况在固件的真实输出里都有对照：

```output
    91: 0800021d     2 FUNC    WEAK   DEFAULT    2 RTC_Alarm_IRQHandler
    96: 0800021d     2 FUNC    WEAK   DEFAULT    2 HardFault_Handler
   102: 0800021d     2 FUNC    WEAK   DEFAULT    2 NMI_Handler
    97: 080001cd     4 FUNC    GLOBAL DEFAULT    2 SysTick_Handler
```

两个没人定义的入口，值都落在了 0800021d 上，那是 Default_Handler 的入口地址。咱们 system.c 里写了 SysTick_Handler，它就成了 GLOBAL，值落在自己的代码上。启动文件的写法咱们在[读启动文件那一页](../../05-boot-and-clock/01-from-reset-to-main/03-read-the-startup-file)逐行看过，这边只补符号表的证据。

第二类在 HAL 的源码里。咱们查到 HAL 用的宏是小写的 `__weak`，它的定义在头文件 stm32f1xx_hal_def.h 第 112 行，展开后得到的就是 `__attribute__((weak))`（CMSIS 另有一个大写的 `__WEAK`，展开后得到的也是同一个属性，HAL 的源码里一处都没有用到它）。带它的函数有 HAL_MspInit、HAL_InitTick、HAL_IncTick 这些，光 stm32f1xx_hal.c 咱们就数出 8 个函数定义带着它，注释里另外提到了 7 处。为什么？因为这些函数 HAL 给了默认实现，但它料到您多半要换。HAL_InitTick 默认是拿 SysTick 数 1ms 的，您要是把时基换成了通用定时器，写自己的 HAL_InitTick，链接器按刚才的规则选您的版本，调用点都改指您的函数。中断回调 HAL_GPIO_EXTI_Callback 也是同一批的，HAL 不知道您接了什么到 EXTI 上，只能给个空的 weak 默认，等您的强定义来顶。

弱符号这么多，固件倒是没跟着膨胀，靠的是 gc-sections 在配合。`-ffunction-sections` 让每个函数各占了一节，链接脚本用 `*(.text*)` 把它们都收进了 .text，`-Wl,--gc-sections` 把入口走不到的节整节丢掉。咱们这个带着 57 个弱符号的固件，size 报出来的 text 也只有 3012 字节。weak 管的是重名时谁让位，没人用的代码交给 gc-sections 收走。

## nm --numeric-sort：四个名字四个地址

最后咱们把整个固件 ELF 交给 nm，加 `--numeric-sort` 按地址排序（手册原文：按符号地址数值排序），再加 `--defined-only` 只看有定义的符号，固件用上一页咱们见过的探针脚本 firmware_probe.sh（它负责把模板编好）：

```bash
.dsh/rewrite/tools/firmware_probe.sh nm --defined-only --numeric-sort
```

完整的输出有 100 行，咱们把头尾贴在下面，中间一段的节奏您看过头尾就知道了：

::: details nm --defined-only --numeric-sort 的头尾节选

头 12 行是代码段的开头，咱们看地址的走势：

```output
08000000 R g_pfnVectors
0800010c T main
08000174 T SystemClock_Config
080001c8 T _init
080001cc T SysTick_Handler
080001d0 T SystemInit
080001d4 W Reset_Handler
080001e2 t CopyDataInit
080001e8 t LoopCopyDataInit
080001f6 t FillZerobss
080001fa t LoopFillZerobss
0800021c W ADC1_2_IRQHandler
```

尾 10 行是 RAM 段和两个收尾的符号，中间 78 行是同节奏的 W 中断入口和 T/t 的 HAL 函数，咱们就不全贴了：

```output
20000000 D SystemCoreClock
20000000 D _sdata
20000004 D uwTickFreq
20000008 D uwTickPrio
2000000c D _edata
2000000c B _sbss
2000000c B uwTick
20000010 B _ebss
20005000 R _estack
f108f85f a BootRAM
```
:::

按地址排序的好处一眼就出来了，符号按节自动分了段：Flash 那头的 0x0800 一段是代码和常量，RAM 那头的 0x2000 一段是数据，咱们要找的四个名字就在这两段里：

| 符号 | 地址 | 字母 | 所在节 | 为什么 |
| --- | --- | --- | --- | --- |
| main | 0x0800010c | `T` | .text | 链接脚本把 `.text*` 全收进了 .text |
| HAL_Init | 0x08000274 | `T` | .text | 同上 |
| SystemCoreClock | 0x20000000 | `D` | .data | system_stm32f1xx.c 第 143 行给了初值 8000000 |
| uwTick | 0x2000000c | `B` | .bss | stm32f1xx_hal.c 第 79 行定义，没写初值 |

地址落在哪个节，咱们没有猜过，是拿节头表核对过的。咱们对固件跑 `readelf -S`，看到的 `.text` 从 0x0800010c 起占了 0xab8 字节，main 和 HAL_Init 都落在了这段里。`.data` 从 0x20000000 起占了 0xc 字节，SystemCoreClock 排的是第一位。`.bss` 从 0x2000000c 起占了 4 字节，只住了 uwTick 一个变量。readelf 的符号表版给的答案一样，`2000000c 4 OBJECT GLOBAL DEFAULT 4 uwTick`，Ndx 4 对的就是 .bss。

对数的时候咱们愣了一下。咱们发现同一个 main，nm 印的是 0x0800010c，readelf 印的却是 0x0800010d，差就出在最低的一位上。Armv7-M 架构手册 A4.1.1 节写明了，Thumb 交互地址是把 bit[0] 当状态标记用的，取指的指令会把它忽略掉的。编译器给函数地址置了 bit[0]，为的是标记 Thumb 函数，readelf 印的是原值，nm 印出来的是偶地址。这个行为咱们在 nm 手册里没有找到条目，所以您把两段输出当观察记录读：两个工具报的是同一个入口，差的就是那个标记位。

```mermaid
flowchart LR
    A["main.o 的 .text.startup.main"] -->|"链接器收集 .text*"| B["ELF .text，0x0800010c 起"]
    C["SystemCoreClock 进 .data"] -->|"收集 .data*"| D["ELF .data，0x20000000 起"]
    E["uwTick 进 .bss"] -->|"收集 .bss*"| F["ELF .bss，0x2000000c 起"]
```

这一页看的都是电脑上的目标文件，板子上咱们还没跑过任何东西。下一页[编译选项落到 ELF 的哪里](./03-where-options-land)还用这套工具，咱们把模板里那几排编译选项逐个打开关掉，看 ELF 各处起什么变化。

<ReferenceCard>
  <ReferenceItem
    id="1"
    title="GNU Binutils 手册 readelf 一节"
    chapter="-S 与 -s 条目"
    quotes="Displays the information contained in the file's section headers"
  />
  <ReferenceItem
    id="2"
    title="GNU Binutils 手册 nm 一节"
    chapter="符号类型字母表与 --numeric-sort 条目"
    quotes="Sort symbols numerically by their addresses || When a weak defined symbol is linked with a normal defined symbol, the normal defined symbol is used with no error"
  />
  <ReferenceItem
    id="3"
    title="GCC 手册"
    chapter="-ffunction-sections、-fdata-sections 条目"
    quotes="Place each function or data item into its own section"
  />
  <ReferenceItem
    id="4"
    author="Arm Limited"
    title="Armv7-M Architecture Reference Manual"
    publisher="ARM"
    year="DDI 0403E.e"
    chapter="A4.1.1 Armv7-M and interworking support"
    quotes="Thumb interworking is held as bit [0] of an interworking address"
  />
  <ReferenceItem
    id="5"
    author="STMicroelectronics"
    title="STM32CubeF1 HAL 与 CMSIS 源码（提交 5f2bc597）"
    chapter="stm32f1xx_hal_def.h:112、cmsis_gcc.h:59、stm32f1xx_hal.c:79/200/211/234/293、system_stm32f1xx.c:143、startup_stm32f103xb.s:202 起"
    quotes="#define __weak  __attribute__((weak)) || uint32_t SystemCoreClock = 8000000;"
  />
</ReferenceCard>
