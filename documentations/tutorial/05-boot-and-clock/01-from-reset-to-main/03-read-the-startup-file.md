---
title: 逐行读启动文件
description: 复位入口到 main 之间那几十行启动代码按什么顺序做了什么。咱们拿黄金模板固件的真跑反汇编对照 ST 的启动文件，把搬数据、清零、调 SystemInit、调 C 库初始化、跳 main 这条线走一遍，六个下划线符号的地址全部回到链接脚本上对号。
chapter: 5
order: 3
tags:
  - blue-pill
  - cortex-m3
  - boot
difficulty: intermediate
---

# 逐行读启动文件

上一页[三种启动模式与 0 地址那扇窗](./02-boot-modes)答掉了复位以后头一条指令从哪儿取的问题，答案落在主 Flash 的开头。这一页咱们要答的是接在后面的那半个问题，从复位入口走到咱们的 main，中间那几十行代码按什么顺序做了什么。这几十行代码的家，就在启动文件 `startup_stm32f103xb.s` 的里面，它是 ST 写的 CMSIS 模板原件。

处理器站[读启动文件那一页](../../02-processor/03-assembly/06-read-the-startup-file)已经把咱们领着裸读验收过一遍，每条指令都回到了那一章的名单上。所以这一页咱们不再教指令，咱们只讲一条主线，它的一头是复位入口，另一头的去处是 main。中间的活咱们数得出来五件。搬的是数据，清的是零，调的有 SystemInit 和 C 库，最后跳的是 main。您不需要会写启动文件，把整条主线读通就够用了。

这一页咱们在电脑上真跑，全程拿黄金模板固件的真输出当证据，反汇编、符号表、字节内容咱们都对着源码逐段核对。真板上才能看到的单步现场，咱们照例留了实验槽位在下面。

## 整条线长什么样

咱们把整条线画出来，后面的每一节咱们都在图上走：

```mermaid
flowchart TB
    A[复位，硬件装好 SP 和 PC] --> B[bl SystemInit]
    B --> C[把 .data 的初值从 Flash 搬进 SRAM]
    C --> D[把 .bss 清成零]
    D --> E[bl __libc_init_array 跑初始化数组]
    E --> F[bl main 进入咱们的世界]
    F --> G[bx lr 预备 main 不回来的场合]
```

图里的每一格咱们在真固件里都有地址、有字节可以对，咱们往下逐格走。

## 六个下划线符号：链接脚本交的坐标

咱们一打开启动文件，开头就摆着五个陌生的名字，链接脚本再给咱们补上一个，凑成整条主线的全部坐标：

```asm
/* start address for the initialization values of the data section.
defined in linker script */
.word _sidata
/* start address for the .data section. defined in linker script */
.word _sdata
/* end address for the .data section. defined in linker script */
.word _edata
/* start address for the .bss section. defined in linker script */
.word _sbss
/* end address for the .bss section. defined in linker script */
.word _ebss
```

注释把话讲了大半，这些名字全都定在了链接脚本里。咱们把黄金模板的 `STM32F103C8TX_FLASH.ld` 相关段落翻出来看：

```ld
_estack = ORIGIN(RAM) + LENGTH(RAM);   /* 栈顶 = SRAM 末尾 */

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
```

`.data` 那一行的 `>RAM AT >FLASH` 是整条坐标的钥匙。它给同一段数据定了两个地址。运行的时候它住在 SRAM 里，咱们管这个叫运行地址，程序里读写 `SystemCoreClock` 这样的全局变量用的就是它。可是断电以后 SRAM 什么都记不住，咱们的初值得存在 Flash 里才熬得过断电，所以链接器把同一批字节在 Flash 里也存了一份，这个存放初值的地址咱们叫它加载地址，`_sidata` 记的就是它，`LOADADDR` 这个链接器函数取的正是加载地址。`.bss` 是没有初值可存的，它只有运行地址，进了 SRAM 之后由启动代码填零。

名和址咱们拿真固件对一遍，nm 在黄金模板的 ELF 里查出来的就是这些：

```bash
.dsh/rewrite/tools/firmware_probe.sh nm -n | grep -E ' (_estack|_sidata|_sdata|_edata|_sbss|_ebss)$'
```

```output
08000bc4 A _sidata
20000000 D _sdata
2000000c D _edata
2000000c B _sbss
20000010 B _ebss
20005000 R _estack
```

六个坐标咱们列成一张表，每个都对上了来处：

| 符号 | 值 | 它记着什么 | 链接脚本里的来处 |
| --- | --- | --- | --- |
| `_estack` | 0x20005000 | 栈顶，SRAM 末尾 | ORIGIN(RAM) 0x20000000 加 LENGTH(RAM) 20K |
| `_sidata` | 0x08000bc4 | .data 初值在 Flash 里的加载地址 | `LOADADDR(.data)` |
| `_sdata` | 0x20000000 | .data 在 SRAM 的起点 | `.data` 段的开头 |
| `_edata` | 0x2000000c | .data 在 SRAM 的终点 | `.data` 段的结尾 |
| `_sbss` | 0x2000000c | .bss 在 SRAM 的起点 | `.bss` 段的开头，紧跟 .data |
| `_ebss` | 0x20000010 | .bss 在 SRAM 的终点 | `.bss` 段的结尾 |

数一数表里的值，几个关系咱们当场就能验出来。SRAM 的地盘从 0x20000000 到 0x20005000 正好是 20K，`_estack` 顶在的是末尾，它就是复位时装进 SP 的值，咱们在[复位那一页](./01-what-reset-sets)已经见过它从向量表第 0 项来。`_sbss` 跟 `_edata` 是相等的，因为 .bss 紧跟在 .data 的后面排。`_edata` 相减 `_sdata` 的结果是 0xc，这说明了 .data 一共 12 字节，这 12 字节里住着谁咱们往下看。`_sidata` 的位置也有讲究，咱们往下读反汇编的时候就把它当场算出来。

## 真跑的反汇编：对照着读

光靠嘴念主线是没意思的，咱们把 Reset_Handler 从真固件里反汇编出来，跟源码并排地摆着看。命令和输出都是真跑的：

```bash
.dsh/rewrite/tools/firmware_probe.sh objdump -d --disassemble=Reset_Handler
```

```output
/home/charliechen/ST-forge/.dsh/rewrite/firmware/build/STM32F1.elf:     file format elf32-littlearm


Disassembly of section .text:

080001d4 <Reset_Handler>:
 80001d4:	f7ff fffc 	bl	80001d0 <SystemInit>
 80001d8:	480b      	ldr	r0, [pc, #44]	@ (8000208 <LoopFillZerobss+0xe>)
 80001da:	490c      	ldr	r1, [pc, #48]	@ (800020c <LoopFillZerobss+0x12>)
 80001dc:	4a0c      	ldr	r2, [pc, #48]	@ (8000210 <LoopFillZerobss+0x16>)
 80001de:	2300      	movs	r3, #0
 80001e0:	e002      	b.n	80001e8 <LoopCopyDataInit>

080001e2 <CopyDataInit>:
 80001e2:	58d4      	ldr	r4, [r2, r3]
 80001e4:	50c4      	str	r4, [r0, r3]
 80001e6:	3304      	adds	r3, #4

080001e8 <LoopCopyDataInit>:
 80001e8:	18c4      	adds	r4, r0, r3
 80001ea:	428c      	cmp	r4, r1
 80001ec:	d3f9      	bcc.n	80001e2 <CopyDataInit>
 80001ee:	4a09      	ldr	r2, [pc, #36]	@ (8000214 <LoopFillZerobss+0x1a>)
 80001f0:	4c09      	ldr	r4, [pc, #36]	@ (8000218 <LoopFillZerobss+0x1e>)
 80001f2:	2300      	movs	r3, #0
 80001f4:	e001      	b.n	80001fa <LoopFillZerobss>

080001f6 <FillZerobss>:
 80001f6:	6013      	str	r3, [r2, #0]
 80001f8:	3204      	adds	r2, #4

080001fa <LoopFillZerobss>:
 80001fa:	42a2      	cmp	r2, r4
 80001fc:	d3fb      	bcc.n	80001f6 <FillZerobss>
 80001fe:	f000 fcab 	bl	8000b58 <__libc_init_array>
 8000202:	f7ff ff83 	bl	800010c <main>
 8000206:	4770      	bx	lr
```

源码和反汇编的对应咱们一处一处认。源码里 `ldr r0, =_sdata` 这样的等号写法，汇编器把它编成了 `ldr r0, [pc, #44]`，取的是字面量池里的数，这是[寻址方式那一页](../../02-processor/03-assembly/02-addressing-modes)认过的老朋友。五个地址常数真摆在池子里，咱们把池子的那段内存也倒出来看：

```bash
.dsh/rewrite/tools/firmware_probe.sh objdump -d --start-address=0x8000208 --stop-address=0x800021c
```

```output
08000208 <LoopFillZerobss+0xe>:
 8000208:	20000000 	.word	0x20000000
 800020c:	2000000c 	.word	0x2000000c
 8000210:	08000bc4 	.word	0x08000bc4
 8000214:	2000000c 	.word	0x2000000c
 8000218:	20000010 	.word	0x20000010
```

池子里的五个字跟表里的五个值一个不差，链接器在链接时就把坐标填好了，代码里一个地址都没有写死。源码的 `adds r3, r3, #4` 反汇编出来是 `adds r3, #4`，两个操作数缩成了一个，意思是没变的，这样的小出入咱们读的时候心里有数就行。表里欠的那个 `_sidata` 咱们也在这儿把它算掉，咱们拿 `objdump -h` 查出 .text 段从 0x0800010c 起长 0xab8，所以把两个数相加就得到 0x08000bc4，原来 .data 的初值就排在代码和常量的后面，咱们见过的 `LOADADDR(.data)` 记下的正是这个位置。

## 搬数据：初值从 Flash 走进 SRAM

拷贝循环是整条主线里最有分量的一段，咱们把它当程序读一遍。进场的时候 r0 里装的是 `_sdata`，r1 里装的是 `_edata`，r2 里装的是 `_sidata`，r3 是从 0 起的偏移。`b LoopCopyDataInit` 的用处是跳过循环体，咱们直接进判断，`adds r4, r0, r3` 算出这一轮要写的地址，`cmp r4, r1` 咱们拿它跟终点比，没到头的话 `bcc` 就回头进 CopyDataInit。循环体里的三行是这么分工的，`ldr r4, [r2, r3]` 从 Flash 的加载地址取一个词，`str r4, [r0, r3]` 写进 SRAM 的运行地址，`adds r3, #4` 把偏移往前挪了一个词。终点判断落在 `_edata` 的身上，因为步长是四、起点也是四的倍数，头一个不再小于终点的地址恰好就是 `_edata`，所以一个词都不多搬。

这段代码干活的成果，咱们拿 .data 里住着的真变量来验。nm 告诉咱们这 12 字节里住着三个 HAL 的全局变量，名单里混着的 `_sdata` 不是变量，它是链接脚本定在段开头的那个坐标，咱们看到它跟 SystemCoreClock 住在同一个地址 0x20000000，所以 grep 把它一并捞了出来：

```bash
.dsh/rewrite/tools/firmware_probe.sh nm | grep -E '2000000[048] [DB]'
```

```output
20000000 D SystemCoreClock
20000000 D _sdata
20000004 D uwTickFreq
20000008 D uwTickPrio
```

SystemCoreClock 记着当前系统时钟的频率数，HAL 的各个角落都拿它换算延时。上电时系统时钟还是 8 MHz 的内部振荡器，所以这个变量该装着 8000000。8000000 的十六进制写法是 0x007A1200，初值在 Flash 里存的是小端序，咱们把 Flash 里的初值倒出来对一对：

```bash
.dsh/rewrite/tools/firmware_probe.sh objdump -s -j .data
```

```output
20000000 00127a00 01000000 10000000           ..z.........
```

咱们把头一个字按小端读回来，读到的正是 0x007A1200，换算回来就是咱们要的 8000000。复制循环跑完了，这个数就从 0x08000bc4 搬进了 0x20000000，此后 `main` 里读 `SystemCoreClock` 读到的才是 8000000。不搬的话，SRAM 里剩下的就只有断电前的残留，咱们读到的数就没法信了。`uwTickFreq` 的初值是 1，`uwTickPrio` 的是 0x10，它们同样各有各的初值等着被搬。

这就是咱们在汇编章欠下的“拷贝 .data 与清 .bss 的完整故事”。更完整的版本还在下一页，初值在 C 代码里写在哪、编译器怎么把它们安排进 Flash，[变量的初值从哪来](./04-initial-values-of-variables)正面讲，咱们在这里把搬运工认下就够。

## 清零：.bss 从随机变成零

C 的默认约定是没写初值的全局变量按零算。可是 SRAM 上电以后是随机的，谁也保证不了它恰好是零，所以这个零得有人替咱们兑现，兑现的人就是清零循环。它的骨架跟拷贝循环一模一样，r2 走的路是从 `_sbss` 到 `_ebss`，每一轮 `str r3, [r2, #0]` 写进去的是一个零。写零的源不花寄存器，因为 r3 进场的时候就是 0，一个现成的零咱们用到底。

咱们手里的固件，.bss 的个头只有 4 字节，住户是 HAL 的节拍计数器：

```output
2000000c B uwTick
```

咱们看着循环跑完，.bss 的 4 个字节，也就是 0x2000000c 到 0x20000010 的那一段，就都成了零。此后来一次 SysTick 中断的工夫，HAL 就把 uwTick 的读数加一，所以计数器从零起算的读数才有意义。

## SystemInit：在咱们的固件里是个空壳

搬数据和清零的前面还有一句 `bl SystemInit`，地址 0x080001d0。它在咱们手里的固件里长什么样，咱们也反汇编出来：

```bash
.dsh/rewrite/tools/firmware_probe.sh objdump -d --disassemble=SystemInit
```

```output
080001d0 <SystemInit>:
 80001d0:	4770      	bx	lr
```

就一条 `bx lr` 的返回，别的什么都没干。汇编章读启动文件的那一页见过这个空壳，当时欠的问题有两个，它为什么空、时钟到底谁配的。在咱们手里的工程里，配置时钟的活由 `main` 里的 SystemClock_Config 干，换频这件事归 [SystemInit 做了什么](./05-systeminit)那一页正面讲，分频倍频的推导留给时钟一章[讲锁相环的那一页](../02-clock-tree/02-pll-and-sysclk)，咱们在这里把“它没干活”的事实用真输出记下就行。

顺序上有个细节咱们要留意，`bl SystemInit` 排在搬数据和清零的前面。也就是说 SystemInit 执行的时候，.data 的初值还没搬，.bss 还是一摊没清的随机数，SystemInit 里任何全局变量的读数都还不能信。咱们的空壳恰好什么都不碰，所以它是安全的。哪个项目要是把真活塞进了 SystemInit，这个顺序就是头一个要检查的地方。

## C 库初始化：把初始化数组跑一遍

清零的下一步是 `bl __libc_init_array`，它来自工具链带的 C 库。它的活是按顺序调用两个数组里登记的函数，一个的名字叫 preinit_array，另一个的叫 init_array。链接脚本给它们留了位置，咱们把脚本里对应的段落翻出来看：

```ld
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
```

上面那句 `KEEP(*(SORT(.init_array.*)))` 咱们现在能对上号了，KEEP 这个关键词告诉链接器不许把这个段的登记项裁掉。C 项目也要跑这一步吗，咱们替您把这个问题问出来，答案是肯定的，因为带属性的初始化函数就登记在这些数组里。只是咱们这个工程没有往数组里登记任何函数，两张表是空的，`__libc_init_array` 进去转一圈就出来了。咱们手里的模板把它保留着，正是注释里写的“C 也保留以防万一”。

## 跳到 main，以及那条没有去处的路

末尾三行是整条主线的出口，咱们把它们摆到跟前看。`bl main` 把 PC 送到的地方是 0x800010c，那里就是咱们写的 main。`bl` 顺手把返回地址写进 LR，可此时 LR 里的老值是复位的默认值 0xffffffff，PM0056 的原话说复位时 LR 装的就是它<RefLink id="1" preview="PM0056, 2.1.3：复位时处理器把 LR 装成的值是 0xFFFFFFFF，PC 从 0x00000004 的复位向量取值" />。架构手册写的后果够直白，复位值会让处理器在拿它做子程序返回的时候出 fault<RefLink id="2" preview="ARM DDI 0403E.e, A2.3：LR 的复位值 0xFFFFFFFF，拿它做子程序返回的话会引发 fault" />。落在最后的 `bx lr` 走的就是这样一条没有去处的路，它预备的是 main 不该回来的场合，main 真返回了，处理器拿 0xffffffff 当地址跳，立刻就 fault 了。咱们在这儿能看明白，“main 不许返回”的纪律到头来是交给硬件来执行的。

## Default_Handler：弱符号怎么顶班

汇编章欠下的三笔，咱们在这儿对一对进度。向量表怎么摆进 Flash 最前面的那一笔，异常章[向量表那一页](../../04-exceptions/01-exception-model/02-vector-table)已经还了，链接脚本把 `.isr_vector` 段 KEEP 在 Flash 的开头。.data 的故事刚才还了，剩下的一笔是 Default_Handler 的顶班机制，咱们在这页把它说清。

启动文件的尾巴上，咱们能看到几十行这样的对子：

```asm
  .weak NMI_Handler
  .thumb_set NMI_Handler,Default_Handler
```

`.weak` 声明出来的弱符号 NMI_Handler，让的是位，别处要是出现了同名定义，就用别处的。`.thumb_set` 再把当前的弱名字指到 Default_Handler 上，而 Default_Handler 里只有一行 `b Infinite_Loop`，原地踏步。配起来的效果咱们用一句话念出来，您在 C 里写一个 `void NMI_Handler(void)`，链接器用您的版本，中断进了 NMI 就调您的函数。您没写的话，链接器落回启动文件的弱定义，中断真来了就原地死循环，固件看起来像挂了，其实是进了 Default_Handler。

咱们拿调试器在这个死循环里停一停，看一眼调用栈里的名字，就知道是哪个中断没写处理函数了，这样的顶班机制是排查“固件突然挂了”的第一入口。向量表里的几十个外设中断全都挂着这样的弱别名，咱们对它们一视同仁。

## 这页在电脑上验过什么

咱们把这页的证据收一下。nm 查出了六个坐标，objdump 反汇编出了 Reset_Handler 的 23 条指令和 SystemInit 的 1 条指令，字面量池的 5 个字、.data 的 12 字节咱们也倒出来过，全部来自黄金模板固件的真跑输出，命令和输出在正文里都是原样贴的。循环怎么一轮一轮走、SP 怎么顶在 0x20005000，这类单步的现场要调试器和开发板，咱们的槽位留在下面。

::: details 实验记录（待补）
验证层：真板（咱们手里的开发板，拿调试器连上去看寄存器和内存的读数就行）。
要观察什么：复位后咱们单步走 Reset_Handler，看 SP 的读数，再看 0x20000000 的 12 字节在拷贝循环前后变了什么，0x2000000c 的 4 字节在清零循环前后又变了什么。
预期现象：SP 咱们读到 0x20005000，拷贝前的 0x20000000 是随机数，拷贝后咱们读到 00 12 7a 00 01 00 00 00 10 00 00 00，清零后 0x2000000c 起的 4 字节是全零，理由是本页贴过的真跑输出与 PM0056 的复位初值。
手册依据：PM0056 的第 2.1.3 节，复位时 SP 从地址 0x00000000 装载，LR 装的是 0xFFFFFFFF。
记录：待填的模板，咱们还没在开发板上验证过。
:::

::: tip 三层验证
- 🖥 电脑：本页的证据都在这一层。nm 查六个符号、objdump 反汇编 Reset_Handler 与 SystemInit、字面量池与 .data 的字节倒出，咱们全在开发电脑上真跑，贴的是真输出。
- 🔬 模拟器：启动这条线的单步追踪、复制循环每一轮的寄存器读数，可以在模拟器里跑，等咱们把固件交给工具链站认过的模拟器 micro-forge 再验。
- 🔌 真板：复位后 SP 与 .data/.bss 的实际读数，咱们的实验槽位留在上面，等板子接上亲手填。
:::

<ReferenceCard>
  <ReferenceItem
    id="1"
    author="STMicroelectronics"
    title="PM0056: STM32F10x Cortex-M3 programming manual"
    publisher="ST"
    year="2018"
    chapter="2.1.3"
    quotes="On reset, the processor loads the MSP with the value from address 0x00000000. || On reset, the processor loads the LR value 0xFFFFFFFF. || On reset, the processor loads the PC with the value of the reset vector, which is at address 0x00000004."
  />
  <ReferenceItem
    id="2"
    author="Arm Limited"
    title="Armv7-M Architecture Reference Manual, ARM DDI 0403E.e"
    publisher="Arm"
    year="2018"
    chapter="A2.3"
    quotes="A reset sets this register to 0xFFFFFFFF. The reset value causes a fault condition if the processor uses it when attempting a subroutine return."
  />
</ReferenceCard>
