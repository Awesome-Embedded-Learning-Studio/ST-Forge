---
title: 位带：一个位放大成一个字的门牌
description: 位带把 1MB 地界里的每个位都配了一个自己的字地址，往别名地址写就是拧那一个位。这一页手算公式得出 0x422201B4，拿模拟器验机制，再拿编译器的反汇编数指令开销。
chapter: 3
order: 4
tags:
  - blue-pill
  - memory
difficulty: intermediate
---

# 位带：一个位放大成一个字的门牌

[上一页](./03-boot-window)把 0 地址那扇窗认完了，地图的骨架到这儿算是齐了。这一页办的是本章的正事：位带。它要解决的问题，您其实天天在碰。C 语言的硬件侧面那一章教过置位的惯用法 `reg |= 1u << 13`，这行 C 落到指令上是三步的活，汇编那一篇的 set_bit 例子看得清楚读改写的样子：ldr 把旧值读回来，中间的指令拼上该拼的位，str 帮咱们把新值写回去。那篇的例子移的是变量，所以中间还多一步 lsls 给咱们拼出掩码。咱们这行用的是常量 `1u << 13`，掩码编译时就定好了，咱们数下来就是读、改、写三步。三步有什么不好？两样。一样是多花了指令，这一页咱们马上真编一版对照来数。另一样更麻烦：读和写中间要是有人插进来改了同一个寄存器，咱们读回来的旧值就会把人家的改动覆盖掉。

GPIO 家有自己的解法 BSRR，您往它的低 16 位写 1，引脚就被您置起来了。您写高 16 位的 1 那回，引脚就被您放下来了。这样一来咱们一次写就完事，也不用咱们读回旧值。这一页咱们看的是架构家的解法，它对位带地界里的所有寄存器都管用，GPIO 只是跟着受益的一个。

## 机制：每个位发一个字的门牌

位带的思路一句话能说完：把位带区里每一个位，都在别名区里配一个自己的字地址。往那个字地址写数，硬件只看写值的第 0 位：这个位是 1 的时候把对应的位放上去，是 0 的时候放下来，写值的其余位一概不理。读那个字地址的时候，读回的是 0 或 1。咱们手里的 str 还是原来的 str，只是地址经过了换算，换算的活归总线做，咱们只管往别名地址写，手里的程序一行都不用多改。

位带的出身咱们顺带交代：它是 Cortex-M3 施工图纸上的特性，Armv7-M 架构手册里没有它的条款。讲它的专章不止一处，咱们知道的《Cortex-M3 权威指南》里也有一章，这一页引的是其中两本，一本讲的是 Cortex-M3 技术参考手册<RefLink id="1" preview="ARM DDI 0337E, 4.2 Bit-banding" />，另一本是 ST 的编程手册 PM0056<RefLink id="2" preview="PM0056 Rev 7, 2.2.5 Bit-banding" />。换算的公式两本写的是同一个，咱们分两步算。头一步算的是 bit_word_offset（目标这个位在位带区里的位置），拿目标字节在位带区里的字节偏移乘 32，咱们再加上位号乘 4 的结果。第二步把别名区的起点 bit_band_base 加上去，得到的就是这个位的字地址。三个量的口径咱们对齐。bit_band_base 取的是别名区的起点，SRAM 侧咱们取 0x22000000，外设侧咱们取 0x42000000。字节偏移咱们指的是目标字节在位带区里的位置，位号咱们按手册的口径说的是这个位在字节里的序号，手册给它划的范围是 0 到 7。咱们这一页代算时拿的是字里的位号（第 13 位），两种口径落到同一个地址。咱们验一遍：把字里的第 13 位换成字节口径，就是第 1 个字节的第 5 位，咱们把它代进公式，算出来的还是乘 32 加 13 乘 4，跟咱们按字口径代的结果一样。

位带区的地界并不是整个 SRAM 或整个外设区，两本手册都只圈了每边开头的 1MB：SRAM 的 0x20000000 至 0x200FFFFF，外设的 0x40000000 至 0x400FFFFF。1MB 装着 2 的 20 次方个字节、每个字节 8 个位，共 2 的 23 次方个位，每个位配 4 字节的门牌，别名区就要 2 的 25 次方字节，咱们换算过来就是 32MB。SRAM 的别名区因此铺在 0x22000000 至 0x23FFFFFF，外设的别名区同理铺到 0x43FFFFFF。F103 的 20KB SRAM 和全部外设都落在了开头的 1MB 里，整块享受位带的待遇。[F103 落位那一页](./02-f103-on-the-map) grep 出来的两个带 BB 字样的宏，咱们现在能对上号了，SRAM_BB_BASE 对的是 SRAM 别名区的起点，PERIPH_BB_BASE 对的是外设别名区的起点。整张换算的图咱们画出来：

```mermaid
flowchart LR
    C["咱们的程序<br/>往别名地址写"] --> A["别名区 0x42000000 起<br/>每个位占 4 字节"]
    A -->|"总线翻译：<br/>读出这个字、改第 13 位、写回去"| B["位带区 0x40000000 起<br/>GPIOC ODR 在 0x4001100C"]
    B --> L["只有第 13 位变了<br/>其余 31 个位原样"]
```

咱们把 GPIOC 的 ODR 第 13 位拿出来手算一遍，这个位管的就是 PC13 那盏板载灯。ODR 的门牌咱们现场补一步：在 F103 落位那一页算过 GPIOC 的基地址是 0x40011000，ODR 的偏移 0x0C 在 C 语言的硬件侧面那一章的寄存器表里列着，咱们拿 0x40011000 加 0x0C，得的就是 0x4001100C，它在位带区里的字节偏移是 0x1100C。咱们代入公式：0x42000000 加上 0x1100C 乘 32 这一乘，咱们得 0x220180，再加上 13 乘 4 的 0x34，得的就是 0x422201B4。这个数咱们马上要三路对质：gcc 编出来的版本对一遍，模拟器里跑出来的对一遍，再加上咱们刚手算的这笔数，三路都对上的话它就立住了。

## 拿 SRAM 把机制验干净

SRAM 这边的读数最干净，咱们拿它把规则看清。下面这段咱们存成 bbsram.s，往 0x20000010 里摆的种子值是 0x12345678，然后咱们只通过别名地址动它的第 13 位，再从原地址读回来看动静。第 13 位的别名地址按公式算：0x22000000 加 0x10 乘 32 的 0x200，加 13 乘 4 的 0x34，得的是 0x22000234：

```asm
    .syntax unified
    .cpu cortex-m3
    .thumb

    .section .isr_vector, "a", %progbits
    .align 2
    .word 0x20005000
    .word Reset_Handler

    .section .text
    .thumb_func
    .global Reset_Handler
Reset_Handler:
    ldr  r0, =0x20000010      /* scratch word in SRAM */
    ldr  r1, =0x12345678
    str  r1, [r0]             /* seed: [0x20000010] = 0x12345678 */
    ldr  r1, =0x22000234      /* alias of bit 13 of word 0x20000010 */
    movs r2, #1
    str  r2, [r1]             /* alias write 1: set bit 13 */
    ldr  r3, [r0]             /* r3 = 0x12347678? */
    movs r2, #0
    str  r2, [r1]             /* alias write 0: clear bit 13 */
    ldr  r4, [r0]             /* r4 = 0x12345678? */
    ldr  r1, =0x22000254      /* alias of bit 21 of word 0x20000010 */
    ldr  r5, [r1]             /* alias read: bit 21 of 0x12345678 = 1? */
park:
    b    park
```

编译链接的活照旧，咱们让它跑十五步停在 park，快照里咱们关心的三个寄存器是这么一副样子：

```console
$ arm-none-eabi-as -mcpu=cortex-m3 -mthumb -o bbsram.o bbsram.s
$ arm-none-eabi-ld -T f103.ld -o bbsram.elf bbsram.o
$ /home/charliechen/micro-forge/build/micro-forge run bbsram.elf \
    --max-steps 15 --snapshot-json bbsram.json
[micro-forge] state=Running stop=MaxSteps
[micro-forge] snapshot → bbsram.json
$ jq '.cpu | {r3: .regs.r3, r4: .regs.r4, r5: .regs.r5}' bbsram.json
{
  "r3": "0x12347678",
  "r4": "0x12345678",
  "r5": "0x00000001"
}
```

咱们逐个对数。r3 读到的是 0x12347678，种子值里只有第 13 位被举了起来，0x5678 变成了 0x7678，其余的 31 个位咱们看着原封没动。r4 读到的是 0x12345678，别名写零把位又放了下去，种子值完整归了位。r5 读到的是 1，位带读也用上了：第 21 位的别名地址 0x22000254 是咱们按公式另算的，0x12345678 的第 21 位确实是 1，读回来的就是裸的 1，不带别的位。

写的载荷咱们再拿两个真跑的对照把规则认全。手册写的判读规则是第 0 位定置清：写值的第 0 位是 1，硬件就给咱们置位，咱们写进去的值第 0 位是 0，它就给咱们清位，其余的位一概不看，手册还给了一个现成的例子，写 0x0E 的效果跟写 0x00 一样<RefLink id="1" preview="ARM DDI 0337E, 4.2.1：Writing 0x00 has the same effect as writing 0x0E" />。头一个对照咱们把载荷换成 0x55，它的第 0 位是 1，照 bbsram.s 的样子编一份跑一轮，读回来的还是 0x12347678，0x55 的其余位一个都没混进去，写值并不是原样地搬运。第二个对照换 0x0E：它是非零的数，第 0 位却是空的，按手册的规则这一写该把位放下来。咱们照老样子编一份 bb0e.s，别名写的载荷换成 0x0E，真跑的读数是：

```console
$ arm-none-eabi-as -mcpu=cortex-m3 -mthumb -o bb0e.o bb0e.s
$ arm-none-eabi-ld -T f103.ld -o bb0e.elf bb0e.o
$ /home/charliechen/micro-forge/build/micro-forge run bb0e.elf \
    --max-steps 10 --snapshot-json bb0e.json
[micro-forge] state=Running stop=MaxSteps
[micro-forge] snapshot → bb0e.json
$ jq '.cpu | {r2: .regs.r2, r3: .regs.r3}' bb0e.json
{
  "r2": "0x0000000e",
  "r3": "0x12347678"
}
```

模拟器把位又举了起来，r3 还是 0x12347678：它做成的规则是非零就置位，第 0 位它是没有看的。两条规则在 0x55 身上给出的是同一个读数，到了 0x0E 身上给出的是相反的读数。这场分歧的另一半要真芯片才能裁决，咱们手里没有真板，只能等板子接上了来对，模拟器做的这一半咱们记进仪器册子。

::: details 实验记录（待补）
验证层：真板（咱们手里的开发板，用调试器写别名地址再读回原地址就行）。
要观察什么：咱们往 0x12345678 的第 13 位的别名地址写一次 0x0E，然后咱们从 0x20000010 把值读回来。
预期现象：按手册的规则第 0 位是 0，咱们该读到 0x12345678，位被清掉了。按模拟器的规则非零就置位，咱们该读到 0x12347678。板子的读数落在哪一边，咱们才能下断言。
手册依据：Cortex-M3 技术参考手册的 4.2.1 节（编号 ARM DDI 0337E），里面写的是写值的 bit[0] 定置清，写 0x00 的效果跟写 0x0E 一样。
记录：咱们还没在开发板上验证过，模板是空的，等板子接上了填。
:::

## 用到灯上：别名地址写的两次

SRAM 这边机制认全了，咱们把它用到灯上。GPIOC 的 ODR 第 13 位的别名地址，手算的答案是 0x422201B4，咱们把下面这段存成 bbled.s，写的两次都是别名地址，写 1 的那回把 PC13 拉高，写 0 的那回拉低，然后从 ODR 的真地址读回来看：

```asm
    .syntax unified
    .cpu cortex-m3
    .thumb

    .section .isr_vector, "a", %progbits
    .align 2
    .word 0x20005000
    .word Reset_Handler

    .section .text
    .thumb_func
    .global Reset_Handler
Reset_Handler:
    ldr  r0, =0x422201B4      /* alias of bit 13 of GPIOC ODR (0x4001100C) */
    ldr  r2, =0x4001100C      /* the real ODR address, to read back */
    movs r1, #1
    str  r1, [r0]             /* alias write 1: PC13 high, LED off */
    ldr  r3, [r2]             /* r3 = ODR now */
    movs r1, #0
    str  r1, [r0]             /* alias write 0: PC13 low, LED on */
    ldr  r4, [r2]             /* r4 = ODR now */
park:
    b    park
```

```console
$ arm-none-eabi-as -mcpu=cortex-m3 -mthumb -o bbled.o bbled.s
$ arm-none-eabi-ld -T f103.ld -o bbled.elf bbled.o
$ /home/charliechen/micro-forge/build/micro-forge run bbled.elf \
    --max-steps 20 --snapshot-json bbled.json
[micro-forge] state=Running stop=MaxSteps
[micro-forge] snapshot → bbled.json
$ jq '.cpu | {r3: .regs.r3, r4: .regs.r4}' bbled.json
{
  "r3": "0x00002000",
  "r4": "0x00000000"
}
$ jq -c '.events[] | select(.dev == "GPIOC")' bbled.json
{"op":"R","addr":"0x4001100c","value":"0x00000000","dev":"GPIOC","ok":true}
{"op":"W","addr":"0x4001100c","value":"0x00002000","dev":"GPIOC","ok":true}
{"op":"R","addr":"0x4001100c","value":"0x00002000","dev":"GPIOC","ok":true}
{"op":"R","addr":"0x4001100c","value":"0x00002000","dev":"GPIOC","ok":true}
{"op":"W","addr":"0x4001100c","value":"0x00000000","dev":"GPIOC","ok":true}
{"op":"R","addr":"0x4001100c","value":"0x00000000","dev":"GPIOC","ok":true}
```

咱们把两样证据分开读。头一样是寄存器里的证据：写 1 之后 ODR 读回的是 0x00002000，正是第 13 位单独举起的样子，写 0 之后归了零。灯的接法是低电平点亮，所以这两下在真板上就是灭和亮，咱们在模拟器里看到的是 ODR 的值，快照的外设段里 GPIOC 的 odr 也记着 0x00000000，终态停在了点亮的那一下。

第二样证据落在 MMIO 的记录里。MMIO 是内存映射 IO 的缩写，说的就是咱们这一章干的事，把外设当成内存地址来读写。快照 JSON 的 events 段记的就是总线上每一笔这样的访问，地址、值和收货人都在。咱们写数的指令从头到尾只碰过别名地址 0x422201B4，程序里另有两笔对照的读落在了真地址上，加起来 GPIOC 设备看见了六次访问，地址全是真地址 0x4001100C。地址是谁换的？总线换的。咱们写别名，总线把 0x422201B4 翻译成了对 0x4001100C 的读改写，头两行的读零写 0x2000 就是一次别名写展开成的两步，读的是旧值、写的是新值，这两步在总线事务里是一体的，中断是插不进去的，手册管这个性质叫原子地改一个位<RefLink id="1" preview="ARM DDI 0337E, 1.2.4 Bus Matrix：atomic read-modify-write for bit-band stores" />。开头咱们担心的那个读改写中间被人插进来的麻烦，位带在总线上就把插进来的空当关死了。

## C 这一层：宏、反汇编和三路对质

C 语言这一层咱们也真编一版，位带的宏写出来是这个样子，咱们存成 bitband.c：

```c
#include <stdint.h>

/* Cortex-M3 bit-band: alias window over the first 1MB of the
   peripheral region. bit_word_addr = 0x42000000
   + (byte_offset * 32) + (bit * 4). */
#define PERIPH_BASE     0x40000000UL
#define PERIPH_BB_BASE  0x42000000UL
#define BB_ADDR(reg, bit) \
    (*(volatile uint32_t *)(PERIPH_BB_BASE + \
        (((uint32_t)(reg) - PERIPH_BASE) * 32UL) + ((uint32_t)(bit) * 4UL)))

#define GPIOC_ODR  (PERIPH_BASE + 0x1100CUL)   /* 0x4001100C */

void led13_bb_set(void)   { BB_ADDR(GPIOC_ODR, 13) = 1u; }
void led13_bb_clear(void) { BB_ADDR(GPIOC_ODR, 13) = 0u; }

uint32_t led13_bb_read(void) { return BB_ADDR(GPIOC_ODR, 13); }

/* the read-modify-write way, for comparison */
void led13_rmw_set(void)
{
    *(volatile uint32_t *)GPIOC_ODR |= (1u << 13);
}
```

```console
$ arm-none-eabi-gcc -mcpu=cortex-m3 -mthumb -O2 -c bitband.c -o bitband.o
$ arm-none-eabi-objdump -d bitband.o

bitband.o:     file format elf32-littlearm

Disassembly of section .text:

00000000 <led13_bb_set>:
   0:	2201      	movs	r2, #1
   2:	4b02      	ldr	r3, [pc, #8]	@ (c <led13_bb_set+0xc>)
   4:	f8c3 21b4 	str.w	r2, [r3, #436]	@ 0x1b4
   8:	4770      	bx	lr
   a:	bf00      	nop
   c:	42220000 	.word	0x42220000

00000010 <led13_bb_clear>:
  10:	2200      	movs	r2, #0
  12:	4b02      	ldr	r3, [pc, #8]	@ (1c <led13_bb_clear+0xc>)
  14:	f8c3 21b4 	str.w	r2, [r3, #436]	@ 0x1b4
  18:	4770      	bx	lr
  1a:	bf00      	nop
  1c:	42220000 	.word	0x42220000

00000020 <led13_bb_read>:
  20:	4b01      	ldr	r3, [pc, #4]	@ (28 <led13_bb_read+0x8>)
  22:	f8d3 01b4 	ldr.w	r0, [r3, #436]	@ 0x1b4
  26:	4770      	bx	lr
  28:	42220000 	.word	0x42220000

0000002c <led13_rmw_set>:
  2c:	4a02      	ldr	r2, [pc, #8]	@ (38 <led13_rmw_set+0xc>)
  2e:	68d3      	ldr	r3, [r2, #12]
  30:	f443 5300 	orr.w	r3, r3, #8192	@ 0x2000
  34:	60d3      	str	r3, [r2, #12]
  36:	4770      	bx	lr
  38:	40011000 	.word	0x40011000
```

咱们头一步对地址。led13_bb_set 的字面量池（编译器把常数集中放在代码区里的一小块只读数据，指令用 pc 相对的 ldr 去取）装着 0x42220000，str.w 的偏移是 436，也就是十六进制的 0x1B4，两头的数一加，得到的就是 0x422201B4。编译器算出来的、咱们手算的、模拟器里真跑的，三个 0x422201B4 对上了，手算的路走通了。再看指令的开销。位带版的写就是一条 str.w，读靠的就是一条 ldr.w，装常数用的 ldr 和 movs 是提前把地址和载荷装进寄存器的。读改写版则三步全须全尾地上了：读回 ODR、orr 拼位、写回去。咱们拿两版一比，判定就落定了，位带版写一个位的活一条指令就够，读改写版要的是三条，开头多花指令的对照到这儿有了准数。开销之外咱们还得到原子性：位带版的读改写由总线一体做成，中断是插不进来的，C 写出来的读改写版是三条分开的指令，中断随时能插进指令与指令的空当里，口子就开在指令与指令的中间。

## 三条边界

位带的用法咱们记下了，三条边界咱们也顺手记下。一条在硬件：公式算出来的别名地址天然按 4 字节对齐，您照公式写就不会错，拿手写常数的时候别把末位抄错。真要谈未对齐访问的处罚，咱们手里的口径是 CCR 里的 UNALIGN_TRP（把未对齐访问变成陷阱的开关）：咱们把它置 1 之后，未对齐的访问会触发 UsageFault<RefLink id="3" preview="PM0056 Rev 7, SCB_CCR，UNALIGN_TRP 位" />，模拟器在这一点上倒是没有罚。一条在写值的判读：手册写的是第 0 位定置清，模拟器做成了非零置位，0x0E 的对照实验咱们前面真跑过了，板子那半的槽位也留好了。一条在时钟：位带写落到的终究是外设寄存器，外设的时钟要是没开，写进去的就算白写，这个前置条件咱们在黄金模板那一章提过。咱们刚跑的 bbled.elf 其实没开 GPIOC 的时钟，ODR 却照样变了，这是模拟器的宽松，真芯片上的这笔要照付。时钟为什么是写寄存器的前置条件，总线矩阵那一章有一页专门算它的来龙去脉，到时候咱们把 RCC 那几个使能位正面接一遍。

::: warning
您要在真芯片上用位带写外设寄存器，动手之前得确认目标外设的时钟已经开了。时钟没开的时候寄存器写不进去，位带给不了豁免。bbled.elf 在模拟器里跑通了，靠的是模拟器没有把时钟门控做进去，您把同样的程序放到真板上，写进去的数就落空了。
:::

::: details 实验记录（待补）
验证层：真板（咱们手里的开发板，用调试器把 CCR 的 UNALIGN_TRP 打开再试）。
要观察什么：咱们把 UNALIGN_TRP 置 1 之后，往一个故意抄错末位的别名地址（比如 0x422201B5）写一次，咱们看看处理器拿什么异常回应咱们。
预期现象：这一写是未对齐的访问，咱们按 UNALIGN_TRP 的条文预期它触发 UsageFault。至于开关关着的时候处理器对未对齐的别名访问做什么，咱们手里的手册没写这个场合的口径，咱们不预设，只把看到的记下来。
手册依据：PM0056 的 Configuration and control register (SCB_CCR) 一节，里面写的是 UNALIGN_TRP 置 1 之后，未对齐的访问会触发 UsageFault。
记录：咱们还没在开发板上验证过，模板是空的，等板子接上了填。
:::

别名地址的换算路，咱们两头都走过一遍，手算的对上了编译器的，编译器的对上了模拟器总线的翻译。下一页咱们把思路再推一步，写地址的手连 CPU 都不用当，请调试器替咱们写外设的地址，[GDB 改内存的点灯一招](./05-gdb-poke-led)。

<ReferenceCard>
  <ReferenceItem
    id="1"
    author="Arm Limited"
    title="Cortex-M3 Technical Reference Manual r1p1, ARM DDI 0337E"
    publisher="Arm"
    year="2006"
    chapter="4.2 Bit-banding, 1.2.4 Bus Matrix"
    quotes="Bit [0] of the value written to a word in the alias region determines the value written to the targeted bit in the bit-band region. || Writing 0x00 has the same effect as writing 0x0E. || atomic read-modify-write for bit-band stores"
  />
  <ReferenceItem
    id="2"
    author="STMicroelectronics"
    title="PM0056: STM32F10x Cortex-M3 programming manual"
    publisher="ST"
    year="2018"
    chapter="2.2.5 Bit-banding"
    quotes="bit_word_offset = (byte_offset x 32) + (bit_number x 4) || The bit-band regions occupy the lowest 1 MB of the SRAM and peripheral memory regions."
  />
  <ReferenceItem
    id="3"
    author="STMicroelectronics"
    title="PM0056: STM32F10x Cortex-M3 programming manual"
    publisher="ST"
    year="2018"
    chapter="Configuration and control register (SCB_CCR)"
    quotes="UNALIGN_TRP: If this bit is set to 1, an unaligned access generates a usage fault."
  />
</ReferenceCard>
