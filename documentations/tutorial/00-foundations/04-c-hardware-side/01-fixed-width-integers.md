---
title: 宽度不能靠猜：寄存器操作为什么不用 int
description: int 的宽度为什么靠不住，定宽类型拿什么把宽度定下来，符号位又给位操作添了什么乱，两段本机真跑的输出。
chapter: 0
order: 1
tags:
  - blue-pill
  - c-language
difficulty: beginner
---

# 宽度不能靠猜：寄存器操作为什么不用 int

本章导语给咱们留了一个问题：黄金模板的代码里，为什么满是 uint32_t、|=、->、volatile 这样的写法。教科书上的 C 语言课很少讲它们，因为每一个名字背后都站着硬件带来的一条约束。这一页咱们从排在最头上的 uint32_t 问起：写寄存器的代码为什么不用 int，非得用这么拗口的名字。

## int 到底多宽

咱们从最不起眼的一件事问起：int 到底多宽？您答不利索也不用惭愧，因为标准自己在这件事上留了余地。咱们手里的 C 标准只承诺 int 至少装得下 16 位，再宽出去多少是编译器替目标平台定下来的事。空讲是没意思的，笔者把一段量尺寸的小程序在开发电脑上真编真跑了一遍，您随时可以在自己机器上复现：

```c
#include <stdio.h>
#include <stdint.h>
#include <limits.h>

int main(void)
{
    printf("sizeof(char)     = %zu\n", sizeof(char));
    printf("sizeof(short)    = %zu\n", sizeof(short));
    printf("sizeof(int)      = %zu\n", sizeof(int));
    printf("sizeof(long)     = %zu\n", sizeof(long));
    printf("sizeof(void *)   = %zu\n", sizeof(void *));
    printf("sizeof(uint32_t) = %zu\n", sizeof(uint32_t));
    printf("INT_MAX    = %d\n", INT_MAX);
    printf("UINT32_MAX = %u\n", UINT32_MAX);
    return 0;
}
```

```console
$ gcc -Wall -Wextra -O2 width.c -o width
$ ./width
sizeof(char)     = 1
sizeof(short)    = 2
sizeof(int)      = 4
sizeof(long)     = 8
sizeof(void *)   = 8
sizeof(uint32_t) = 4
INT_MAX    = 2147483647
UINT32_MAX = 4294967295
```

咱们量出来的数是这样的：int 是 4 字节的，long 和指针都是 8 字节的。char 和 short 的麻烦小一些，它们在咱们量到的两个目标上分别占 1 字节和 2 字节，真正跟着目标走的是 long 和指针的宽度。

## 换个目标再问一遍

咱们再拿同一门语言去问那套给 Cortex-M3 干活的编译器。arm-none-eabi-gcc 是面向 ARM 芯片的交叉编译器，咱们在开发电脑上就能让它编出板子能跑的代码。这一步不用真编什么程序，它替目标量好的尺寸全写在预定义宏里，`-dM -E` 让它把量好的宏整个倒出来，咱们筛出宽度那几条：

```console
$ echo | gcc -dM -E - | grep -E '__SIZEOF_(INT|LONG|SHORT|POINTER)__'
#define __SIZEOF_POINTER__ 8
#define __SIZEOF_LONG__ 8
#define __SIZEOF_INT__ 4
#define __SIZEOF_SHORT__ 2
$ echo | arm-none-eabi-gcc -mcpu=cortex-m3 -mthumb -dM -E - | grep -E '__SIZEOF_(INT|LONG|SHORT|POINTER)__'
#define __SIZEOF_INT__ 4
#define __SIZEOF_POINTER__ 4
#define __SIZEOF_LONG__ 4
#define __SIZEOF_SHORT__ 2
```

两回提问咱们都待在同一台电脑上，用的还是同一个 gcc 家族，变的只是目标：long 从 8 字节缩成 4 字节了，指针也从 8 缩到了 4。而 uint32_t 两边都是 4。这个名字的宽度由标准直接规定：无符号、恰好 32 位，编译器和目标谁也改不动它的宽度。咱们把这一批类型叫**定宽类型**：uint8_t 是一个字节宽的，uint16_t 是两个字节宽的，后面到[处理器章读流水线的那一页](../../02-processor/02-pipeline/01-three-stage-pipeline)碰半字读写的时候它们会出场，道理跟 uint32_t 的是同一条。

标准为什么放任 int 这么漂着？因为 int 的宽度是各家按目标顺手定的，编译器想给目标挑一个它算得最快的宽度，咱们在 16 位机和 32 位机上就会量出不一样的结果。这个自由对通用程序是无害的，可对咱们要摸的寄存器就是隐患了，所以咱们写寄存器的代码时把它收回来，换 stdint.h 里那批定宽的名字。

## 寄存器为什么非要定宽

为什么这件事对咱们要紧？到[结构体指针](./03-struct-pointer-and-registers)那一页咱们会看到，摸寄存器的手法是把一个结构体摆到固定地址上，结构体成员一格一格对应芯片里物理排好的寄存器。咱们拿 GPIO 的 BSRR（置位复位寄存器）当例子，翻 RM0008（ST 给 STM32F10xxx 编的参考手册）GPIO 一章的寄存器表，BSRR 的低 16 位是管置位的 BSy，高 16 位是管复位的 BRy，咱们把这 32 个位都点过名了，而且咱们只能按字访问它<RefLink id="1" preview="RM0008 Rev 21, 9.2.5 节 GPIOx_BSRR" />。

咱们要摸的寄存器在芯片里实打实是 32 位的，没有商量的余地。结构体的成员要是写成了 int，在本机上占的恰好也是 4 字节，布局只是运气好蒙对的，等哪天换了目标、换了编译器，咱们就可能跟手册对不上。咱们一用上定宽类型，宽度就不用赌运气了，标准替咱们担着。ST 自家的头文件也是这么干的，咱们工程里用到的 stm32f103xb.h 里，GPIO_TypeDef 的七个成员清一色是 `__IO uint32_t`，没有一个位置是留给 int 的<RefLink id="2" preview="stm32f103xb.h, L357-L366" />。

## 符号也得挑：右移的两副面孔

宽度咱们定下来了，可符号的事跟着就来了。寄存器里存的是**位模式**，32 个开关状态的快照，咱们不把它当普通的数看。咱们拿掩码筛它的时候要的是逻辑右移，也就是高位的空缺拿 0 填满。而有符号数右移的时候，gcc 给的是算术右移，高位补的是符号位。咱们把同一个位模式喂进去，两种右移就分了家，笔者跑了一段对比给您看：

```c
#include <stdio.h>
#include <stdint.h>

int main(void)
{
    int32_t  s = INT32_MIN;
    uint32_t u = 0x80000000u;

    printf("int32_t  min        >> 4 = 0x%08X\n", (uint32_t)(s >> 4));
    printf("uint32_t 0x80000000 >> 4 = 0x%08X\n", u >> 4);
    return 0;
}
```

```console
$ gcc -Wall -Wextra -O2 shift.c -o shift
$ ./shift
int32_t  min        >> 4 = 0xF8000000
uint32_t 0x80000000 >> 4 = 0x08000000
```

咱们拿同一个 0x80000000 对比着读：

```mermaid
flowchart LR
    A["同一个位模式 0x80000000"] -->|"按 uint32_t 右移 4 位"| B["高位补 0，得到 0x08000000"]
    A -->|"按 int32_t 右移 4 位"| C["高位补符号位 1，得到 0xF8000000"]
```

unsigned 的版本右移 4 位得到 0x08000000，腾出来的高 4 位补的全是 0。signed 的版本得到 0xF8000000，右移腾出来的那 4 位全被符号 1 填满了。咱们要是拿这个结果当掩码去测位，测出来全是亮的，结果全错。

所以两个习惯咱们从这一页起定下来：类型用无符号的定宽类型，位掩码写成 1u 而不是 1。那个 u 是必需的，咱们别把它当装饰随手删掉。`1 << 31` 把 1 挪进了 32 位 int 的符号位，这一步在 C 标准那里判的是未定义行为，`1u << 31` 才是干净的写法。

::: warning
掩码里的字面量要带上 u，`1u` 这个习惯您从这一页保持到后面的每一页，带符号的移位在 C 标准那里是会翻脸的。
:::

位模式摆在咱们手里之后，怎么置位、清位、翻转、测位，四个惯用法的写法和宏身上那层密密的括号，下一页咱们在[跟单个位打交道](./02-bit-operations)里一项一项练。

<ReferenceCard>
  <ReferenceItem
    id="1"
    author="STMicroelectronics"
    title="RM0008: STM32F101xx, STM32F102xx, STM32F103xx, STM32F105xx and STM32F107xx reference manual"
    publisher="ST"
    year="2021"
    chapter="9.2.5 GPIOx_BSRR"
    quotes="Bits 31:16 BRy: Port x Reset bit y (y= 0 .. 15). These bits are write-only and can be accessed in Word mode only || Bits 15:0 BSy: Port x Set bit y (y= 0 .. 15). These bits are write-only and can be accessed in Word mode only."
  />
  <ReferenceItem
    id="2"
    author="STMicroelectronics"
    title="stm32f103xb.h — CMSIS device header for STM32F1"
    publisher="ST"
    year="2016"
    chapter="L357-L366 GPIO_TypeDef"
    quotes="typedef struct { __IO uint32_t CRL; __IO uint32_t CRH; __IO uint32_t IDR; __IO uint32_t ODR; __IO uint32_t BSRR; __IO uint32_t BRR; __IO uint32_t LCKR; } GPIO_TypeDef;"
  />
</ReferenceCard>
