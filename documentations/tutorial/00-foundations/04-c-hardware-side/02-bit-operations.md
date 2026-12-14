---
title: 跟单个位打交道：置位、清位、翻转、测位
description: 一个 32 位寄存器里怎么只动一位，四个位运算惯用法的写法和输出，宏身上那层括号在防什么，读改写三步会出什么乱子。
chapter: 0
order: 2
tags:
  - blue-pill
  - c-language
difficulty: beginner
---

# 跟单个位打交道：置位、清位、翻转、测位

[宽度不能靠猜](./01-fixed-width-integers)那一页咱们把类型定成了 uint32_t，掩码写成了 1u。类型的事定好了，新问题跟着就来：咱们点 PC13 的灯，动的只是输出数据寄存器 ODR 里的第 13 位，可 C 语言偏偏没给咱们“只改一位”的运算符。这一页笔者拿与、或、异或、取反这几种位运算（测位还要借上一页的右移），把嵌入式代码里天天见的四个惯用法组出来，在开发电脑上逐个跑给您看。

## 四个惯用法

动手之前咱们得看清对手。一个 32 位的寄存器里挤着 32 个开关，咱们拿 ODR 来说，它的低 16 位一根对应一根引脚，PC13 占的就是第 13 位<RefLink id="1" preview="RM0008 Rev 21, 9.2.4 节 GPIOx_ODR：Bits 15:0 ODRy" />。邻位说不定正干着别的活呢，所以咱们动第 13 位的时候，旁边 31 位咱们一个都不去惊动。四个惯用法咱们天天要碰，各管的事摆在一起看。表里写法用到的 BIT(n)，咱们约定成把 1 左移 n 位得到的那个掩码，它的宏定义在这一页下面的代码块里：

| 想干的活 | 一行写法 | 效果 |
| --- | --- | --- |
| 置位 | `reg \|= BIT(n)` | 第 n 位强制变 1，别的位不动 |
| 清位 | `reg &= ~BIT(n)` | 第 n 位强制变 0，别的位不动 |
| 翻转 | `reg ^= BIT(n)` | 第 n 位 0 变 1、1 变 0 |
| 测位 | `(reg >> n) & 1u` | 读出第 n 位是 0 还是 1 |

置位那一行值得咱们念一遍。或运算的性格是有一边为 1 就得到 1，您看 BIT(13) 这个掩码只有第 13 位是 1，所以或完之后，第 13 位不管原来是什么都被抬成了 1。其余 31 位咱们拿 0 去或，0 或任何值得到的都还是原来的值，原来的样子也就保住了。清位换了个思路，走的是与运算加取反：咱们把掩码取反，取反后的掩码就只剩第 13 位是 0，再拿它跟原来的值一与，第 13 位就归了 0，其余的位跟着 1 相与，也就原样通过了。

剩下两个咱们看得更快。翻转借的是异或的性格，两边不同的时候才得到 1，掩码的对应位是 1，原值的对应位一翻就翻过来了，咱们再翻一次，它就翻了回去。测位您看最直白，咱们把第 n 位右移到最低位，这时咱们再跟 1 一与，除了最低位其余位全被抹成了 0，留下的就是第 n 位自己。

## 宏的写法，真跑一遍

咱们把四个惯用法写成宏，拿一个 uint32_t 变量当 ODR 的替身操练，程序把每一步的值按十六进制和二进制都打出来：

```c
#include <stdio.h>
#include <stdint.h>

#define BIT(n)             (1u << (n))
#define SET_BIT(reg, n)    ((reg) |=  BIT(n))
#define CLEAR_BIT(reg, n)  ((reg) &= ~BIT(n))
#define TOGGLE_BIT(reg, n) ((reg) ^=  BIT(n))
#define READ_BIT(reg, n)   (((reg) >> (n)) & 1u)

static void dump(const char *label, uint32_t reg)
{
    printf("%-24s 0x%08X  ", label, reg);
    for (int i = 31; i >= 0; i--) {
        putchar((reg & BIT(i)) ? '1' : '0');
        if (i > 0 && i % 8 == 0) {
            putchar(' ');
        }
    }
    putchar('\n');
}

int main(void)
{
    uint32_t odr = 0x00000000u;

    dump("start", odr);
    SET_BIT(odr, 13);
    dump("after SET_BIT(odr, 13)", odr);
    CLEAR_BIT(odr, 13);
    dump("after CLEAR_BIT(odr, 13)", odr);
    TOGGLE_BIT(odr, 5);
    dump("after TOGGLE_BIT(odr, 5)", odr);
    printf("READ_BIT(odr, 5)  = %u\n", READ_BIT(odr, 5));
    printf("READ_BIT(odr, 13) = %u\n", READ_BIT(odr, 13));
    return 0;
}
```

```console
$ gcc -Wall -Wextra -O2 bitops.c -o bitops
$ ./bitops
start                    0x00000000  00000000 00000000 00000000 00000000
after SET_BIT(odr, 13)   0x00002000  00000000 00000000 00100000 00000000
after CLEAR_BIT(odr, 13) 0x00000000  00000000 00000000 00000000 00000000
after TOGGLE_BIT(odr, 5) 0x00000020  00000000 00000000 00000000 00100000
READ_BIT(odr, 5)  = 1
READ_BIT(odr, 13) = 0
```

咱们对着输出走读一遍。SET_BIT 之后值成了 0x00002000，二进制里就第 13 位亮了一个 1，而 0x2000 正是 1 左移 13 位的结果，这就是 PC13 在 ODR 里的位置。CLEAR_BIT 又把它归了 0，TOGGLE_BIT 把第 5 位翻了面，READ_BIT 如实报出了 1 和 0。咱们逐行核对下来，结果四个动作一次都没有惊动邻居位。

## 宏身上那层括号在防什么

宏身上的括号密密麻麻，值得咱们多看一眼。宏是纯文本的替换，咱们得留意，预处理器它是连一个运算都不做的。咱们哪天写出 `SET_BIT(odr | mask, n - 1)` 这样的实参，少了一层括号，替换出来的运算次序就全乱了。惯例的写法是每个参数咱们各套一层，整体咱们再套一层，您往后在 ST 官方头文件里看到的也是这个样子。

清位的掩码值得咱们手算一遍。BIT(13) 咱们算出来是 0x00002000，按位取反就成了 0xFFFFDFFF，咱们拿它跟原值相与，每一位的结果咱们摆到下面表里：

| 位 | 原值 | ~BIT(13) | 相与结果 |
| --- | --- | --- | --- |
| 第 13 位 | 任意 | 0 | 0 |
| 其余 31 位 | 任意 | 1 | 原值 |

式子您不用背。您手算过这一遍，往后咱们见了四个惯用法就都认得，工程里千变万化的位操作代码，咱们看下来全是咱们今天练的四个动作换着名字出现。

## 测位也可以写成函数

测位的惯用法也常有人不写成宏，换成内联函数的写法，笔者真跑过一遍：

```c
static inline uint32_t read_bit(uint32_t reg, uint32_t n)
{
    return (reg >> n) & 1u;
}
```

```console
$ gcc -Wall -Wextra -O2 inline_test.c -o inline_test
$ ./inline_test
read_bit(odr, 5)  = 1
read_bit(odr, 13) = 0
```

两种写法的长短咱们摆在一起看。宏的长处是不挑类型，您手里不管是什么整型都塞得进去。函数的长处是有类型检查，您传错了参数，编译器它当场就报错给您看，不会替您把错悄悄带进硬件。咱们后面的工程里两种都会见到，咱们见到哪个顺手就用哪个。

## 读改写三步，中间会有人插队

咱们还得留意一层别扭。`|=` 这类写法在硬件眼里是三步：咱们读出寄存器，咱们改好目标位，咱们再整体写回。三步中间要是中断插进来改了同一个寄存器，咱们写回的就是一份旧值，中断的改动就被盖掉了。GPIO 外设为此备了一个叫 BSRR 的寄存器，咱们写它一步就到位，这个乱子天生轮不到咱们头上<RefLink id="2" preview="RM0008 Rev 21, 9.2 节：BSRR 与 BRR 的用途是让对 GPIO 寄存器的读改访问是原子的" />。它躲开乱子的办法是干脆不读：BSRR 的每个位写 1 就把 ODR 的对应位置位或复位，咱们在手册的 9.2.5 节里读到这些位只写不读，所以置位清位都不用取回旧值，读改写三步里读和写之间的那道缝，在这里就压根不存在了。

```mermaid
flowchart LR
    A["咱们读出 ODR"] --> B["咱们改第 13 位"]
    B --> C["中断插进来，改了第 5 位并写回"]
    C --> D["咱们把旧值整体写回，第 5 位的改动被盖掉"]
```

::: details 实验记录（待补）
验证层：真板（咱们手里的开发板，用调试器读寄存器的读数就行）。
要观察什么：咱们往 ODR 的第 13 位写 1，然后咱们读回整个 ODR。
预期现象：读回来咱们预期只有第 13 位是 1，其余 31 位应当还是原来的值，依据是手册里 ODRy 的位定义。
手册依据：RM0008 Rev 21 的 9.2.4 节，原文里 ODRy 的位定义写的是 Bits 15:0 ODRy（Port output data，这里的 y 取 0 到 15）。
记录：待填的模板，咱们还没在开发板上验证过。
:::

一个寄存器是这么对付了，可寄存器在芯片里是排成一片的，咱们一个地址一个地址地摸下去太慢，咱们也不觉得这是个正经办法。恰好 C 语言里有一种东西帮咱们这个忙，它照着硬件的样子，帮咱们把一排寄存器装进一个名字，下一页咱们在[结构体指针](./03-struct-pointer-and-registers)里看它。

<ReferenceCard>
  <ReferenceItem
    id="1"
    author="STMicroelectronics"
    title="RM0008: STM32F101xx, STM32F102xx, STM32F103xx, STM32F105xx and STM32F107xx reference manual"
    publisher="ST"
    year="2021"
    chapter="9.2.4 GPIOx_ODR"
    quotes="Bits 15:0 ODRy: Port output data (y= 0 .. 15)"
  />
  <ReferenceItem
    id="2"
    author="STMicroelectronics"
    title="RM0008: STM32F101xx, STM32F102xx, STM32F103xx, STM32F105xx and STM32F107xx reference manual"
    publisher="ST"
    year="2021"
    chapter="9.2 与 9.2.5 GPIOx_BSRR"
    quotes="The purpose of the GPIOx_BSRR and GPIOx_BRR registers is to allow atomic read/modify accesses to any of the GPIO registers. This way, there is no risk that an IRQ occurs between the read and the modify access."
  />
</ReferenceCard>
