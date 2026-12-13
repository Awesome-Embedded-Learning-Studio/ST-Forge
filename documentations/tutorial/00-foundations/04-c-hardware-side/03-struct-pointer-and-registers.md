---
title: 结构体指针：把一排寄存器装进一个名字
description: 一个 GPIO 端口就是排成一排的七个寄存器，咱们用结构体把它描出来，把指针转到固定地址上，GPIOC->BSRR 这行代码就落到了 0x40011010。
chapter: 0
order: 3
tags:
  - blue-pill
  - c-language
difficulty: beginner
---

# 结构体指针：把一排寄存器装进一个名字

上一页收拾位操作的时候，咱们留了一个尾巴：读改写三步中间会有人插队，GPIO 为此备了一个叫 BSRR 的寄存器。认芯片那一页咱们埋过一句伏笔：`GPIOC->BSRR = ...` 这样的代码看着是在写内存，驱动的其实是硬件。这一页咱们把这个构造看懂：寄存器在芯片里怎么排，结构体怎么照着它摆，指针怎么落到地址上，一行 C 赋值到了机器层面变成了什么。至于 GPIOC 为什么住在 0x40011000、整个 4GB 空间怎么划，那是[内存映射那一章](../../03-memory/01-memory-map/)的正题，咱们就在这里把手法练熟。

## 一个端口就是一排寄存器

咱们翻开 RM0008 的 GPIO 章节，它的功能描述把每个端口的成员都点到了名：两个 32 位的配置寄存器 CRL 和 CRH，两个 32 位的数据寄存器 IDR 和 ODR，一个 32 位的置位复位寄存器 BSRR，一个 16 位的复位寄存器 BRR，还有一个 32 位的锁定寄存器 LCKR<RefLink id="1" preview="RM0008 Rev 21, 9.1 节：每个端口有两个配置寄存器、两个数据寄存器、一个置位复位寄存器、一个复位寄存器和一个锁定寄存器" />。

七个寄存器在芯片里排成一排的，每个都占满一个 4 字节的格子，地址也就一步一步地往上加。RM0008 在每个寄存器的小节里都写了 Address offset（地址偏移：从这个端口起始地址数起的距离），咱们把它们汇成一张表：

| 寄存器 | 中文名 | 偏移 |
| --- | --- | --- |
| CRL | 配置低寄存器 | 0x00 |
| CRH | 配置高寄存器 | 0x04 |
| IDR | 输入数据寄存器 | 0x08 |
| ODR | 输出数据寄存器 | 0x0C |
| BSRR | 置位复位寄存器 | 0x10 |
| BRR | 复位寄存器 | 0x14 |
| LCKR | 锁定寄存器 | 0x18 |

BRR 自己只有低 16 位是有效的，但它的格子照样占足 4 字节，所以后面的 LCKR 还是落在 0x18。偏移表是这一页的主角，咱们接下来就要让 C 语言里的一种东西跟偏移表一个格子一个格子地对上。

## 结构体天生就是这个形状

C 语言里恰好有一种生出来就是成员挨个摆放的东西，咱们叫它结构体。uint32_t 的成员正好 4 字节一步，跟表里的偏移一步一步正好合拍。ST 的官方头文件就是用一个结构体把整排寄存器描出来的，咱们照它的样子写一份，然后把手册里的偏移写成注释，让编译器自己交代它给成员安排的位置。offsetof 问的是这个成员离结构体开头多远，咱们用开发电脑的 gcc 真跑：

```c
#include <stdio.h>
#include <stddef.h>
#include <stdint.h>

typedef volatile struct {
    uint32_t CRL;   /* 0x00 */
    uint32_t CRH;   /* 0x04 */
    uint32_t IDR;   /* 0x08 */
    uint32_t ODR;   /* 0x0C */
    uint32_t BSRR;  /* 0x10 */
    uint32_t BRR;   /* 0x14 */
    uint32_t LCKR;  /* 0x18 */
} GPIO_TypeDef;

#define GPIOC_BASE  0x40011000UL
#define GPIOC       ((GPIO_TypeDef *)GPIOC_BASE)

int main(void)
{
    printf("sizeof(GPIO_TypeDef) = %zu\n", sizeof(GPIO_TypeDef));
    printf("offsetof CRL  = 0x%02X\n", (unsigned)offsetof(GPIO_TypeDef, CRL));
    printf("offsetof CRH  = 0x%02X\n", (unsigned)offsetof(GPIO_TypeDef, CRH));
    printf("offsetof IDR  = 0x%02X\n", (unsigned)offsetof(GPIO_TypeDef, IDR));
    printf("offsetof ODR  = 0x%02X\n", (unsigned)offsetof(GPIO_TypeDef, ODR));
    printf("offsetof BSRR = 0x%02X\n", (unsigned)offsetof(GPIO_TypeDef, BSRR));
    printf("offsetof BRR  = 0x%02X\n", (unsigned)offsetof(GPIO_TypeDef, BRR));
    printf("offsetof LCKR = 0x%02X\n", (unsigned)offsetof(GPIO_TypeDef, LCKR));
    printf("GPIOC_BASE + offsetof(BSRR) = 0x%08lX\n",
           (unsigned long)GPIOC_BASE + offsetof(GPIO_TypeDef, BSRR));
    printf("&GPIOC->BSRR = %p\n", (void *)&GPIOC->BSRR);
    return 0;
}
```

```console
$ gcc -Wall -Wextra -O2 gpio_typedef.c -o gpio_typedef
$ ./gpio_typedef
sizeof(GPIO_TypeDef) = 28
offsetof CRL  = 0x00
offsetof CRH  = 0x04
offsetof IDR  = 0x08
offsetof ODR  = 0x0C
offsetof BSRR = 0x10
offsetof BRR  = 0x14
offsetof LCKR = 0x18
GPIOC_BASE + offsetof(BSRR) = 0x40011010
&GPIOC->BSRR = 0x40011010
```

咱们对着输出走读。sizeof 报了 28，是七个成员各 4 字节加出来的，成员中间也就没有空隙了，因为四字节的成员自然对齐到四字节的边界，布局跟手册里的表完全对上。开头那个 typedef 里多出来的 volatile 这个词，是给编译器下的禁令，少了一个词轮询就出乱子，咱们下一页[volatile](./04-volatile)专门讲它，这里您只要知道官方头文件里的寄存器结构体都带着它就行了。

底下的两行才是正主。GPIOC 的起始地址 0x40011000，是咱们从 RM0008 的寄存器边界地址表里查来的，表里给 GPIO Port C 划的范围，是从 0x4001 1000 到 0x4001 13FF 的这一段<RefLink id="2" preview="RM0008 Rev 21, Table 3 Register boundary addresses：0x4001 1000 - 0x4001 13FF GPIO Port C" />。起始地址加上 offsetof 算出的 0x10，得到的就是 0x40011010。咱们再把 `&GPIOC->BSRR` 打出来，打出来的还是同一个数。所以 `GPIOC->BSRR = ...` 这行赋值，写的就是 0x40011010 这个地址。

## 指针一转，名字就落在了地址上

机关全在这一行 `#define GPIOC ((GPIO_TypeDef *)GPIOC_BASE)` 里：把一个整数地址硬转成结构体指针。咱们把地址一转，GPIOC 这个名字就住在了 0x40011000 上，往后咱们写 `GPIOC->ODR`、写 `GPIOC->BSRR`，写的是结构体成员，摸的是物理寄存器。咱们把这层对应关系画成了图：

```mermaid
flowchart LR
    A["GPIOC 指针<br/>落在 0x40011000"] --> B["成员 ODR<br/>偏移 0x0C"]
    A --> C["成员 BSRR<br/>偏移 0x10"]
    B --> D["地址 0x4001100C<br/>ODR 寄存器"]
    C --> E["地址 0x40011010<br/>BSRR 寄存器"]
```

这个手法咱们在电脑上只能算地址，是没法真写的。咱们开发电脑的内存里，0x40011010 这个地址没住着任何 GPIO，程序要是真的往那里写了一趟，操作系统当场就把进程收走了，咱们会看到一个段错误。所以这一页的每段代码都只算地址、打印地址，真写进去的活儿，就得等板子和模拟器来接手了，黄金模板的几页会把第一盏灯真点起来。

## 编成指令再看一眼

光看 C 还不过瘾，咱们把一次成员写入编成 Cortex-M3 的指令看看。咱们让 led_on 来点亮板载灯。咱们的板载灯接在 PC13 上，低电平的时候才是亮的，所以要点灯就得把 PC13 拉低。BSRR 的高 16 位写 1 正好把对应的引脚清 0，第 13 位挪到高半区就成了整体的第 29 位，于是咱们写下 `1u << (13u + 16u)`<RefLink id="3" preview="RM0008 Rev 21, 9.2.5 节 GPIOx_BSRR：Bits 31:16 BRy 写 1 复位对应的 ODRy 位" />：

```c
#include <stdint.h>

typedef volatile struct {
    uint32_t CRL;
    uint32_t CRH;
    uint32_t IDR;
    uint32_t ODR;
    uint32_t BSRR;
    uint32_t BRR;
    uint32_t LCKR;
} GPIO_TypeDef;

void led_on(volatile GPIO_TypeDef *gpio)
{
    gpio->BSRR = 1u << (13u + 16u);
}
```

咱们用板子同款的交叉编译器编一下，再用 objdump（把编出来的目标文件还原成汇编的工具）反汇编：

```console
$ arm-none-eabi-gcc -mcpu=cortex-m3 -mthumb -O2 -c bsrr_store.c -o bsrr_store.o
$ arm-none-eabi-objdump -d bsrr_store.o

bsrr_store.o:     file format elf32-littlearm

Disassembly of section .text:

00000000 <led_on>:
   0:	f04f 5300 	mov.w	r3, #536870912	@ 0x20000000
   4:	6103      	str	r3, [r0, #16]
   6:	4770      	bx	lr
```

咱们编出来的 led_on 一共就三条指令。mov.w 把 0x20000000 装进了 r3，它正是 1 左移 29 位的结果，也就是 BR13 的掩码。str 把 r3 写到 r0 指向的地址再加 16 的地方，r0 里住的是咱们传进来的 gpio 指针，ARM 家的函数头一个参数放在这，细的咱们到[调用约定那一页](../../02-processor/03-assembly/04-calling-convention)再展开。这个 16 正是 offsetof 算出来的 BSRR 偏移，编译器把结构体布局直接编进了指令。

咱们把这行 C 从头再走一遍。`gpio->BSRR = ...` 在 C 的世界里是一句成员赋值，到了汇编就只剩一条 store，落在了 0x40011010 这个地址上。咱们往那里写 0x20000000，芯片就把 PC13 拉低了。

::: details 实验记录（待补）
验证层：真板（咱们手里的开发板，用调试器读寄存器的读数就行）。
要观察什么：咱们拿调试器把 GPIOC 的时钟使能和 PC13 的配置做好，然后咱们往 0x40011010 写入 0x20000000，再读回 ODR（地址 0x4001100C）的值。
预期现象：咱们应当看到 ODR 的第 13 位从 1 变成 0，板载灯跟着亮了起来，理由是 BSRR 高 16 位写 1 复位对应的 ODR 位。
手册依据：RM0008 Rev 21 的 9.2.5 节，Bits 31:16 BRy 写 1 复位对应的 ODRy 位。
记录：待填的模板，咱们还没在开发板上验证过。
:::

这一页咱们把寄存器的名字怎么起的、地址怎么算的、写入怎么落到指令上，都从头走了一遍。下一页咱们换个方向，从往寄存器写的这一半走到等寄存器变的那一半，看看少了 volatile 这个词，轮询怎么就变成了死循环。

<ReferenceCard>
  <ReferenceItem
    id="1"
    author="STMicroelectronics"
    title="RM0008: STM32F101xx, STM32F102xx, STM32F103xx, STM32F105xx and STM32F107xx reference manual"
    publisher="ST"
    year="2021"
    chapter="9.1 GPIO functional description"
    quotes="Each of the general-purpose I/O ports has two 32-bit configuration registers (GPIOx_CRL, GPIOx_CRH), two 32-bit data registers (GPIOx_IDR, GPIOx_ODR), a 32-bit set/reset register (GPIOx_BSRR), a 16-bit reset register (GPIOx_BRR) and a 32-bit locking register (GPIOx_LCKR)."
  />
  <ReferenceItem
    id="2"
    author="STMicroelectronics"
    title="RM0008: STM32F101xx, STM32F102xx, STM32F103xx, STM32F105xx and STM32F107xx reference manual"
    publisher="ST"
    year="2021"
    chapter="Table 3 Register boundary addresses"
    quotes="0x4001 1000 - 0x4001 13FF   GPIO Port C"
  />
  <ReferenceItem
    id="3"
    author="STMicroelectronics"
    title="RM0008: STM32F101xx, STM32F102xx, STM32F103xx, STM32F105xx and STM32F107xx reference manual"
    publisher="ST"
    year="2021"
    chapter="9.2.5 GPIOx_BSRR"
    quotes="Address offset: 0x10 || Bits 31:16 BRy: Port x Reset bit y (y= 0 .. 15) ... 1: Reset the corresponding ODRx bit"
  />
</ReferenceCard>
